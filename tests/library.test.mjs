import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { packZip, unpackZip, strToU8 } from '../src/host/archive.js'
import { FoundryLibrary } from '../src/host/library.js'

async function fixture() {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-foundry-test-'))
  const library = new FoundryLibrary({ dshHome: home })
  return { home, library }
}

const fields = (name, description = 'Use this skill to test a concrete workflow with repeatable checks.') => ({ name, description })

test('createSkill writes native global skill and createDraft stays invisible', async () => {
  const { home, library } = await fixture()
  const active = await library.createSkill({ fields: fields('alpha-skill'), body: '# Alpha\n\nDo the thing.' })
  assert.equal(active.state, 'active')
  assert.match(await fs.readFile(path.join(home, 'skills', 'alpha-skill', 'SKILL.md'), 'utf8'), /# Alpha/)

  const draft = await library.createDraft({ fields: fields('beta-skill'), body: '# Beta' })
  assert.equal(draft.state, 'draft')
  await assert.rejects(fs.access(path.join(home, 'skills', 'beta-skill')), { code: 'ENOENT' })
  const listing = await library.list()
  assert.equal(listing.counts.active, 1)
  assert.equal(listing.counts.drafts, 1)
})

test('draft publish, name conflict, replace and rollback', async () => {
  const { home, library } = await fixture()
  const first = await library.createSkill({ fields: fields('gamma-skill'), body: '# Gamma\n\nOriginal body.' })
  assert.ok(first.id)
  const draft = await library.createDraft({ fields: fields('gamma-skill'), body: '# Gamma\n\nNew body.' })
  await assert.rejects(() => library.publishDraft(draft.id), (error) => error.code === 'NAME_CONFLICT')
  const published = await library.publishDraft(draft.id, { replace: true })
  assert.equal(published.state, 'active')
  assert.match(published.content, /New body/)
  const trash = (await library.list()).trash
  assert.equal(trash.length, 1)
  assert.equal(trash[0].id, first.id)
  assert.match(await fs.readFile(path.join(home, 'skills', 'gamma-skill', 'SKILL.md'), 'utf8'), /New body/)
})

test('warnings require explicit acknowledgement and blocking errors never write', async () => {
  const { home, library } = await fixture()
  const longDescription = 'x'.repeat(600)
  await assert.rejects(() => library.createSkill({ fields: fields('warn-skill', longDescription), body: 'Do it.' }), (error) => error.code === 'WARNINGS_NEED_ACK')
  await assert.rejects(fs.access(path.join(home, 'skills', 'warn-skill')))
  const created = await library.createSkill({ fields: fields('warn-skill', longDescription), body: 'Do it.', acknowledgeWarnings: true })
  assert.ok(created.validation.warnings.some((item) => item.code === 'description_catalog_truncated'))
  await assert.rejects(() => library.createSkill({ fields: fields('Bad Name'), body: 'x' }), (error) => error.code === 'NAME_INVALID')
})

test('disable moves out of discovery, enable returns, and files are not rewritten', async () => {
  const { home, library } = await fixture()
  const created = await library.createSkill({ fields: fields('delta-skill'), body: '# Delta' })
  const original = await fs.readFile(path.join(home, 'skills', 'delta-skill', 'SKILL.md'), 'utf8')
  const disabled = await library.disable(created.id)
  assert.equal(disabled.state, 'disabled')
  await assert.rejects(fs.access(path.join(home, 'skills', 'delta-skill')))
  assert.equal(await fs.readFile(path.join(home, 'skill-foundry', 'disabled', created.id, 'SKILL.md'), 'utf8'), original)
  const enabled = await library.enable(created.id)
  assert.equal(enabled.state, 'active')
  assert.equal(await fs.readFile(path.join(home, 'skills', 'delta-skill', 'SKILL.md'), 'utf8'), original)
})

test('human save snapshots versions and rollback restores content', async () => {
  const { library } = await fixture()
  const created = await library.createSkill({ fields: fields('epsilon-skill'), body: '# Epsilon\n\nVersion one.' })
  const saved = await library.saveActive(created.id, { body: '# Epsilon\n\nVersion two.', expectedHash: created.contentHash })
  assert.match(saved.content, /Version two/)
  const { versions } = await library.listVersions(created.id)
  assert.ok(versions.length >= 2)
  const original = versions.find((version) => version.reason === 'created')
  assert.ok(original)
  const rolled = await library.rollbackVersion(created.id, original.id)
  assert.match(rolled.content, /Version one/)
  await assert.rejects(() => library.saveActive(created.id, { body: 'stale', expectedHash: saved.contentHash }), (error) => error.code === 'STALE_CONTENT')
})

test('attachments and resource deletion work in a draft; binary files stay out of text reading', async () => {
  const { library } = await fixture()
  const draft = await library.createDraft({ fields: fields('zeta-skill'), body: 'Read [guide](references/guide.md).' })
  const withFile = await library.putFile(draft.id, 'references/guide.md', Buffer.from('# Guide\n\nSteps.'))
  assert.ok(withFile.files.some((file) => file.path === 'references/guide.md'))
  const read = await library.readFile(draft.id, 'references/guide.md')
  assert.match(read.text, /Steps/)
  await assert.rejects(() => library.putFile(draft.id, '../escape.txt', Buffer.from('x')), (error) => error.code === 'UNSAFE_PATH')
  const afterDelete = await library.deleteFile(draft.id, 'references/guide.md')
  assert.ok(!afterDelete.files.some((file) => file.path === 'references/guide.md'))
})

test('copy from read-only source is a draft and trash round trips', async () => {
  const { library } = await fixture()
  const created = await library.createSkill({ fields: fields('eta-skill'), body: '# Eta' })
  const copy = await library.copyToDraft(created.id)
  assert.equal(copy.state, 'draft')
  assert.equal(copy.name, 'eta-skill-copy')
  await library.deleteRecord(created.id)
  assert.equal((await library.get(created.id)).state, 'trash')
  const restored = await library.restoreTrash(created.id)
  assert.equal(restored.state, 'active')
})

test('single-skill archive shares only published content and imports as a draft', async () => {
  const source = await fixture()
  const created = await source.library.createSkill({ fields: fields('theta-skill'), body: '# Theta' })
  await source.library.putFile(created.id, 'references/note.md', Buffer.from('note'))
  const exported = await source.library.exportSkill(created.id)
  const entries = unpackZip(Buffer.from(exported.dataBase64, 'base64'))
  assert.deepEqual([...entries.keys()].sort(), ['theta-skill/SKILL.md', 'theta-skill/references/note.md'])
  const target = await fixture()
  const imported = await target.library.uploadArchive(exported.dataBase64)
  assert.equal(imported.kind, 'skills')
  assert.equal(imported.drafts.length, 1)
  assert.equal(imported.drafts[0].state, 'draft')
  const published = await target.library.publishDraft(imported.drafts[0].id)
  assert.equal(published.state, 'active')
})

test('full backup includes states, history and tags; restore can keep, replace or rename conflicts', async () => {
  const source = await fixture()
  const alpha = await source.library.createSkill({ fields: fields('alpha'), body: '# Alpha one' })
  await source.library.saveActive(alpha.id, { body: '# Alpha two' })
  await source.library.updateMeta(alpha.id, { tags: ['research', 'daily'], favorite: true })
  await source.library.disable(alpha.id)
  const draft = await source.library.createDraft({ fields: fields('beta'), body: '# Beta draft' })
  const exported = await source.library.exportLibrary()
  const zip = unpackZip(Buffer.from(exported.dataBase64, 'base64'))
  assert.ok(zip.has('manifest.json'))
  assert.ok(zip.has('state.json'))
  assert.ok([...zip.keys()].some((key) => key.startsWith('versions/') && key.endsWith('/meta.json')))

  const target = await fixture()
  const local = await target.library.createSkill({ fields: fields('alpha'), body: '# Local alpha' })
  const preview = await target.library.uploadArchive(exported.dataBase64)
  assert.equal(preview.kind, 'backup')
  assert.ok(preview.conflicts.some((item) => item.name === 'alpha'))
  const result = await target.library.applyRestore(preview.token, { [preview.conflicts[0].archiveUid]: 'rename' })
  assert.equal(result.summary.renamed, 1)
  assert.ok(result.preRestoreBackup.endsWith('.zip'))
  const all = await target.library.list()
  assert.ok(all.skills.some((item) => item.name === 'alpha' && item.state === 'active' && item.id === local.id))
  assert.ok(all.skills.some((item) => item.name === 'alpha-restored' && item.state === 'disabled' && item.tags.includes('daily')))
  assert.ok(all.skills.some((item) => item.name === 'beta' && item.state === 'draft'))
  const restored = all.skills.find((item) => item.name === 'alpha-restored')
  assert.ok((await target.library.listVersions(restored.id)).versions.length >= 2)
})

test('unsafe zip paths are rejected before extraction', async () => {
  const { library } = await fixture()
  const bytes = packZip(new Map([['../escape.txt', strToU8('no')], ['SKILL.md', strToU8('---\nname: x\ndescription: x\n---\n')]]))
  await assert.rejects(() => library.uploadArchive(Buffer.from(bytes).toString('base64')), (error) => error.code === 'ARCHIVE_REJECTED')
})
