import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { FoundryAI, isChineseDescription, validateChineseDescription } from '../src/host/ai.js'
import { FoundryLibrary } from '../src/host/library.js'
import { parseSkillMarkdown, replaceDescriptionMarkdown } from '../src/host/frontmatter.js'

const fields = (name, description = 'Use this skill to review a local document and return a concise checklist.') => ({ name, description })

async function setup({ answer = '{"description":"当需要快速检查本地文档时，用这个技能返回简洁的核对清单。"}', finishError = false } = {}) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-foundry-description-test-'))
  const library = new FoundryLibrary({ dshHome: home })
  const calls = []
  const ctx = {
    get(name) {
      if (name === 'llm') return {
        stream(options) {
          calls.push(options)
          return (async function* () {
            if (finishError) {
              yield { type: 'finish', reason: { kind: 'error', failure: { code: 'NO_CREDENTIAL', message: 'No credential.' } } }
              return
            }
            yield { type: 'text-delta', index: 0, text: answer }
            yield { type: 'usage', usage: { inputTokens: 30, outputTokens: 20, totalTokens: 50 } }
            yield { type: 'finish', reason: { kind: 'stop' } }
          })()
        },
      }
      if (name === 'modelController') return {
        catalog: async () => ({
          default: { provider: 'test-provider', model: 'test-model' },
          groups: [{ id: 'test-provider', name: 'Test Provider', models: [{ id: 'test-model', name: 'Test Model' }] }],
          failures: [],
        }),
      }
      return undefined
    },
  }
  const ai = new FoundryAI(ctx, library)
  return { home, library, ai, calls }
}

test('Chinese description validation requires a single complete Chinese sentence', () => {
  assert.equal(isChineseDescription('把英文技能描述译写为中文一句话。'), true)
  assert.equal(isChineseDescription('Translate this skill description.'), false)
  assert.equal(validateChineseDescription('把英文技能描述译写为中文一句话。').ok, true)
  assert.equal(validateChineseDescription('第一句话。第二句话。').ok, false)
  assert.equal(validateChineseDescription('Use this skill to review documents.').ok, false)
  assert.equal(validateChineseDescription('第一行\n第二行').ok, false)
  assert.equal(validateChineseDescription('中'.repeat(501)).reason, 'too_long')
})

test('description replacement changes only the YAML scalar and preserves the Markdown body byte-for-byte', () => {
  const body = '\n# Keep me\r\n\r\n- trailing spaces   \r\n\r\nNo final newline'
  const raw = `---\n# keep this comment\nname: surgical-skill\ndescription: Old English description.\nlicense: MIT\nuser-invocable: true\n---\n${body}`
  const next = replaceDescriptionMarkdown(raw, '只替换中文描述。')
  assert.ok(next.endsWith(`---\n${body}`), 'body after frontmatter must be untouched')
  assert.match(next, /# keep this comment/)
  const parsed = parseSkillMarkdown(next)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.data.description, '只替换中文描述。')
  assert.equal(parsed.data.license, 'MIT')
  assert.equal(parsed.data['user-invocable'], true)
})

test('AI suggests a Chinese description without writing; accepting saves a snapshot that rolls back to the old text', async () => {
  const { library, ai, calls } = await setup()
  const created = await library.createSkill({ fields: fields('zh-active'), body: '# Workflow\n\nKeep the original body exactly.' })
  await library.putFile(created.id, 'references/guide.md', Buffer.from('attachment stays byte-identical'))
  const before = await library.get(created.id)
  const oldVersion = (await library.listVersions(created.id)).versions[0]
  assert.ok(oldVersion)
  const suggestion = await ai.describe({ id: created.id })
  assert.equal(suggestion.skipped, false)
  assert.match(suggestion.candidate, /快速检查本地文档/)
  assert.equal(suggestion.model.provider, 'test-provider')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].tools.length, 0)
  assert.match(calls[0].system, /不可信数据/)
  assert.match(calls[0].messages[0].content[0].text, /untrusted|SKILL_DATA/i)
  assert.equal((await library.get(created.id)).content, before.content, 'generation must not write')

  const updated = await library.updateDescription(created.id, { description: suggestion.candidate, expectedHash: before.contentHash })
  assert.equal(updated.description, suggestion.candidate)
  assert.equal(updated.body, before.body)
  assert.equal(updated.fields.license, before.fields.license)
  assert.equal((await library.readFile(created.id, 'references/guide.md')).text, 'attachment stays byte-identical')
  const versions = await library.listVersions(created.id)
  assert.equal(versions.versions.some((item) => item.reason === 'description-zh'), true)
  const restored = await library.rollbackVersion(created.id, oldVersion.id)
  assert.equal(restored.description, before.description)
  assert.equal(restored.body, before.body)
})

test('draft description replacement creates and rolls back draft snapshots', async () => {
  const { library, ai } = await setup()
  const draft = await library.createDraft({ fields: fields('zh-draft'), body: 'Draft body stays.' })
  const suggestion = await ai.describe({ id: draft.id })
  const updated = await library.updateDescription(draft.id, { description: suggestion.candidate, expectedHash: draft.contentHash })
  assert.equal(updated.description, suggestion.candidate)
  const versions = await library.listVersions(draft.id)
  const old = versions.versions.find((item) => item.reason === 'before-description')
  assert.ok(old)
  const restored = await library.rollbackVersion(draft.id, old.id)
  assert.equal(restored.description, draft.description)
  assert.equal(restored.body, draft.body)
})

test('batch skip avoids the model for Chinese descriptions; invalid output and stale edits never write', async () => {
  const { library, ai, calls } = await setup()
  const chinese = await library.createDraft({ fields: fields('already-zh', '用于整理会议记录并输出待办事项。') })
  const skipped = await ai.describe({ id: chinese.id, skipChinese: true })
  assert.equal(skipped.skipped, true)
  assert.equal(skipped.reason, 'already_chinese')
  assert.equal(calls.length, 0)

  const english = await library.createDraft({ fields: fields('english-draft'), body: '# Draft body' })
  const before = await library.get(english.id)
  await library.saveDraft(english.id, { fields: { description: 'A changed English description.' } })
  await assert.rejects(() => library.updateDescription(english.id, { description: '把旧描述替换为中文。', expectedHash: before.contentHash }), (error) => error.code === 'STALE_CONTENT')
  assert.equal((await library.get(english.id)).description, 'A changed English description.')

  const invalid = await setup({ answer: '{"description":"Translate this to English."}' })
  const skill = await invalid.library.createSkill({ fields: fields('invalid-ai'), body: '# Body' })
  const original = await invalid.library.get(skill.id)
  await assert.rejects(() => invalid.ai.describe({ id: skill.id }), (error) => error.code === 'DESCRIPTION_INVALID')
  assert.equal((await invalid.library.get(skill.id)).content, original.content)
  const failed = await setup({ finishError: true })
  const skill2 = await failed.library.createSkill({ fields: fields('failed-ai'), body: '# Body' })
  await assert.rejects(() => failed.ai.describe({ id: skill2.id }), (error) => error.code === 'AI_FAILED')
  assert.equal((await failed.library.get(skill2.id)).description, 'Use this skill to review a local document and return a concise checklist.')
})

test('disabled skills cannot receive a direct description replacement', async () => {
  const { library } = await setup()
  const skill = await library.createSkill({ fields: fields('disabled-zh'), body: '# Body' })
  await library.disable(skill.id)
  await assert.rejects(() => library.updateDescription(skill.id, { description: '停用技能不能直接替换描述。' }), (error) => error.code === 'DESCRIPTION_NOT_EDITABLE')
})
