import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { packZip, strToU8 } from '../src/host/archive.js'
import { FoundryGitHub } from '../src/host/github.js'
import { FoundryLibrary } from '../src/host/library.js'
import { FoundryStore } from '../src/host/store.js'
import { FoundryUpdates } from '../src/host/updates.js'

function packageBytes(name, description, extraFiles = {}) {
  const files = new Map([
    [`${name}/SKILL.md`, strToU8(`---\nname: ${name}\ndescription: ${description}\nlicense: MIT\n---\n\n# Workflow\n\nRead the input and return a checklist.\n`)],
    ...Object.entries(extraFiles).map(([rel, text]) => [`${name}/${rel}`, strToU8(text)]),
  ])
  const bytes = packZip(files)
  return { bytes, digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex') }
}

async function storeSetup() {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-foundry-updates-store-'))
  const library = new FoundryLibrary({ dshHome: home })
  let version = '1.0.0'
  let pkg = packageBytes('store-skill', 'Use this skill to inspect a store file and return a checklist.')
  let warningFiles = {}
  let storeUrl = 'http://127.0.0.1:8787'
  const fetchImpl = async (url) => {
    const parsed = new URL(url)
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (parsed.pathname === '/api/v1/store') return json({ protocol: 'skill-foundry-store', protocolVersion: '1.0', name: 'Update Store' })
    const latest = { version, digest: pkg.digest, size: pkg.bytes.length, publishedAt: '2026-12-25T00:00:00Z' }
    const item = { id: 'store-skill', name: 'store-skill', description: 'Store metadata', publisher: { displayName: 'Publisher' }, tags: [], license: 'MIT', compatibility: 'dsh', latestVersion: latest, updatedAt: '2026-12-25T00:00:00Z' }
    if (parsed.pathname === '/api/v1/skills/store-skill') return json({ ...item, versions: [latest] })
    if (parsed.pathname === '/api/v1/skills/store-skill/versions/' + version) return json({ ...latest, license: 'MIT', downloadUrl: `/api/v1/skills/store-skill/versions/${version}/download` })
    if (parsed.pathname === `/api/v1/skills/store-skill/versions/${version}/download`) return new Response(pkg.bytes, { status: 200, headers: { 'content-type': 'application/zip' } })
    return json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404)
  }
  const store = new FoundryStore({ library, fetchImpl })
  const github = new FoundryGitHub({ library, fetchImpl: async () => new Response('{}', { status: 500 }) })
  const updates = new FoundryUpdates({ library, store, github })
  const install = async () => {
    await store.connect({ url: storeUrl })
    const result = await store.install({ id: 'store-skill' })
    await library.publishDraft(result.draft.id)
    return result.draft.id
  }
  return {
    library, store, updates, install,
    setVersion(next, description, files = {}) { version = next; pkg = packageBytes('store-skill', description, files); warningFiles = files },
    setStoreUrl(next) { storeUrl = next },
    get package() { return pkg },
  }
}

test('store update check compares the latest published version; clean skill updates with snapshots', async () => {
  const ctx = await storeSetup()
  const id = await ctx.install()
  const before = await ctx.library.get(id)
  const oldVersion = (await ctx.library.listVersions(id)).versions[0]
  let checked = await ctx.updates.check({ id })
  assert.equal(checked.available, false)
  assert.equal(checked.locallyModified, false)
  ctx.setVersion('2.0.0', 'Use this skill to inspect a store file and return a prioritized checklist.')
  checked = await ctx.updates.check({ id })
  assert.equal(checked.available, true)
  assert.equal(checked.currentVersion, '1.0.0')
  assert.equal(checked.latestVersion, '2.0.0')
  const applied = await ctx.updates.apply({ id })
  assert.equal(applied.outcome, 'updated')
  assert.equal(applied.skill.state, 'active')
  assert.equal(applied.skill.source.version, '2.0.0')
  assert.match(applied.skill.description, /prioritized/)
  const versions = (await ctx.library.listVersions(id)).versions
  assert.ok(versions.some((item) => item.reason === 'source-update'))
  const rolled = await ctx.library.rollbackVersion(id, oldVersion.id)
  assert.equal(rolled.description, before.description)
})

test('store updates with warnings need explicit acknowledgement and change nothing before confirmation', async () => {
  const ctx = await storeSetup()
  const id = await ctx.install()
  const before = await ctx.library.get(id)
  ctx.setVersion('2.0.0', 'Use this skill to inspect a store file and run its helper.', { 'scripts/helper.sh': '#!/bin/sh\necho never-run\n' })
  await assert.rejects(() => ctx.updates.apply({ id }), (error) => error.code === 'WARNINGS_NEED_ACK' && error.details.issues.some((item) => item.code === 'script_attachment'))
  assert.equal((await ctx.library.get(id)).content, before.content)
  const applied = await ctx.updates.apply({ id, acknowledgeWarnings: true })
  assert.equal(applied.outcome, 'updated')
  assert.equal(applied.skill.source.version, '2.0.0')
  assert.ok(applied.skill.files.some((file) => file.path === 'scripts/helper.sh'))
})

test('locally edited store skills are never overwritten: the remote update becomes a separate draft', async () => {
  const ctx = await storeSetup()
  const id = await ctx.install()
  await ctx.library.updateDescription(id, { description: '我本地编辑过的技能描述，用于检查更新保护。' })
  const edited = await ctx.library.get(id)
  ctx.setVersion('2.0.0', 'Use this skill to inspect a store file and return a prioritized checklist.')
  const checked = await ctx.updates.check({ id })
  assert.equal(checked.available, true)
  assert.equal(checked.locallyModified, true)
  const applied = await ctx.updates.apply({ id })
  assert.equal(applied.outcome, 'draft')
  assert.equal(applied.reason, 'LOCAL_CHANGES')
  assert.notEqual(applied.draft.id, id)
  assert.equal(applied.draft.state, 'draft')
  assert.equal(applied.draft.source.version, '2.0.0')
  assert.equal((await ctx.library.get(id)).content, edited.content, 'edited active skill must stay untouched')
})

test('store source mismatch and no-source states fail closed', async () => {
  const ctx = await storeSetup()
  const id = await ctx.install()
  await ctx.store.disconnect()
  await assert.rejects(() => ctx.updates.check({ id }), (error) => error.code === 'STORE_SOURCE_MISMATCH')
  const manual = await ctx.library.createDraft({ fields: { name: 'manual-draft', description: 'A manual skill without import provenance.' }, body: '# Manual' })
  await assert.rejects(() => ctx.updates.check({ id: manual.id }), (error) => error.code === 'NO_SOURCE')
})

async function githubSetup() {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-foundry-updates-github-'))
  const library = new FoundryLibrary({ dshHome: home })
  let commit = '1'.repeat(40)
  let description = 'Use this skill to inspect a GitHub file and return a checklist.'
  const blobs = new Map()
  let tree = []
  const rebuild = () => {
    blobs.clear(); tree = []
    const content = `---\nname: github-skill\ndescription: ${description}\nlicense: MIT\n---\n\n# Workflow\n\nRead the input and return a checklist.\n`
    tree.push({ path: 'skills/github-skill/SKILL.md', type: 'blob', mode: '100644', sha: 'skill-md', size: Buffer.byteLength(content) })
    blobs.set('skill-md', content)
    tree.push({ path: 'README.md', type: 'blob', mode: '100644', sha: 'readme', size: 10 })
    blobs.set('readme', '# Repository')
  }
  rebuild()
  const fetchImpl = async (url) => {
    const pathname = new URL(url).pathname
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (pathname === '/repos/owner/demo') return json({ full_name: 'owner/demo', private: false, default_branch: 'main' })
    if (pathname === '/repos/owner/demo/commits') return json([{ sha: commit }])
    if (pathname === `/repos/owner/demo/git/trees/${commit}`) return json({ sha: commit, tree, truncated: false })
    if (pathname.startsWith('/repos/owner/demo/git/blobs/')) {
      const sha = pathname.split('/').pop()
      return json({ sha, size: Buffer.byteLength(blobs.get(sha)), encoding: 'base64', content: Buffer.from(blobs.get(sha)).toString('base64') })
    }
    return json({ message: 'Not found' }, 404)
  }
  let confirm = true
  const ctx = {
    get(name) {
      if (name !== 'userQuestions') return undefined
      return { ask: async (request) => {
        const q = request.questions[0]
        if (q.multiSelect) return { answers: [{ id: q.id, selected: q.options.map((option) => option.label) }] }
        return { answers: [{ id: q.id, selected: [q.options[0].label] }] }
      } }
    },
  }
  const github = new FoundryGitHub({ library, ctx, fetchImpl })
  const store = new FoundryStore({ library, fetchImpl })
  const updates = new FoundryUpdates({ library, store, github })
  const install = async () => {
    const exec = { agent: { id: 'update-agent' }, signal: new AbortController().signal }
    const task = await github.startImport({ url: 'https://github.com/owner/demo' })
    await github.inspect({ taskId: task.taskId }, exec)
    await github.select({ taskId: task.taskId }, exec)
    const imported = await github.importSelected({ taskId: task.taskId }, exec)
    return imported.results[0].draftId
  }
  return { library, updates, install, setCommit(next, desc) { commit = next; description = desc; rebuild() } }
}

test('GitHub update check compares the latest commit and updates a clean active skill in place', async () => {
  const ctx = await githubSetup()
  const id = await ctx.install()
  let checked = await ctx.updates.check({ id })
  assert.equal(checked.available, false)
  assert.equal(checked.latestCommit, '1'.repeat(40))
  ctx.setCommit('2'.repeat(40), 'Use this skill to inspect a GitHub file and return a prioritized checklist.')
  checked = await ctx.updates.check({ id })
  assert.equal(checked.available, true)
  assert.equal(checked.latestCommit, '2'.repeat(40))
  assert.equal(checked.pathPresent, true)
  const applied = await ctx.updates.apply({ id })
  assert.equal(applied.outcome, 'updated')
  assert.equal(applied.skill.source.commit, '2'.repeat(40))
  assert.match(applied.skill.description, /prioritized/)
  assert.equal(applied.skill.state, 'active')
})

test('locally edited GitHub skill keeps edits and receives the remote update as a separate draft', async () => {
  const ctx = await githubSetup()
  const id = await ctx.install()
  await ctx.library.updateDescription(id, { description: '我本地改写的描述，更新时不能被覆盖。' })
  const edited = await ctx.library.get(id)
  ctx.setCommit('2'.repeat(40), 'Use this skill to inspect a GitHub file and return a prioritized checklist.')
  const checked = await ctx.updates.check({ id })
  assert.equal(checked.locallyModified, true)
  const applied = await ctx.updates.apply({ id })
  assert.equal(applied.outcome, 'draft')
  assert.equal(applied.draft.source.commit, '2'.repeat(40))
  assert.equal((await ctx.library.get(id)).content, edited.content)
  assert.equal(applied.draft.state, 'draft')
})
