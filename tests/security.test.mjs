import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { bytesToBase64, packZip, strToU8, unpackZip } from '../src/host/archive.js'
import { FoundryLibrary } from '../src/host/library.js'

const fields = (name, description = 'Use this skill to test a concrete workflow with repeatable checks.') => ({ name, description })

async function fixture(prefix = 'skill-foundry-security-') {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  return { home, library: new FoundryLibrary({ dshHome: home }) }
}

test('publish replace preflights the destination and never orphans the live skill', async () => {
  const { home, library } = await fixture()
  await fs.mkdir(path.join(home, 'skills'), { recursive: true })
  await fs.writeFile(path.join(home, 'skills', 'shadow.md'), '---\nname: shadow\ndescription: Flat skill that must survive.\n---\n\n# Flat\n')
  // An unregistered directory with the same directory name blocks publishing.
  await fs.mkdir(path.join(home, 'skills', 'shadow'), { recursive: true })
  await fs.writeFile(path.join(home, 'skills', 'shadow', 'keep.txt'), 'local data')
  const listing = await library.list()
  const original = listing.skills.find((item) => item.name === 'shadow')
  assert.equal(original.state, 'active')
  const draft = await library.createDraft({ fields: fields('shadow'), body: '# Replacement' })
  await assert.rejects(() => library.publishDraft(draft.id, { replace: true }), (error) => error.code === 'NAME_CONFLICT')
  assert.equal((await library.get(original.id)).state, 'active')
  assert.equal(await fs.readFile(path.join(home, 'skills', 'shadow.md'), 'utf8').then((text) => text.includes('must survive')), true)
  assert.equal(await fs.readFile(path.join(home, 'skills', 'shadow', 'keep.txt'), 'utf8'), 'local data')
  assert.equal((await library.get(draft.id)).state, 'draft')
})

test('version rollback preserves ignored git, node_modules and symlinks', async (t) => {
  const { home, library } = await fixture()
  const created = await library.createSkill({ fields: fields('rollback-keep'), body: '# First' })
  const skillDir = path.join(home, 'skills', 'rollback-keep')
  await fs.mkdir(path.join(skillDir, '.git'), { recursive: true })
  await fs.writeFile(path.join(skillDir, '.git', 'config'), '[core]\n')
  await fs.mkdir(path.join(skillDir, 'node_modules', 'dep'), { recursive: true })
  await fs.writeFile(path.join(skillDir, 'node_modules', 'dep', 'index.js'), 'export default 1')
  await library.putFile(created.id, 'assets/old.txt', Buffer.from('old'))
  const saved = await library.saveActive(created.id, { body: '# Second', expectedHash: created.contentHash })
  assert.equal(saved.state, 'active')
  const versions = (await library.listVersions(created.id)).versions
  const first = versions.find((item) => item.reason === 'created') ?? versions.at(-1)
  await library.rollbackVersion(created.id, first.id)
  assert.equal(await fs.readFile(path.join(skillDir, '.git', 'config'), 'utf8'), '[core]\n')
  assert.equal(await fs.readFile(path.join(skillDir, 'node_modules', 'dep', 'index.js'), 'utf8'), 'export default 1')
  await assert.rejects(fs.access(path.join(skillDir, 'assets', 'old.txt')), { code: 'ENOENT' })
  const after = await library.get(created.id)
  assert.match(after.content, /# First/)
  assert.equal(after.files.some((file) => file.path === 'assets/old.txt'), false)
})

test('restore conflicts cover logical names that differ from disk entry names', async () => {
  const source = await fixture()
  await source.library.createSkill({ fields: fields('alpha'), body: '# Alpha from backup' })
  const backup = await source.library.exportLibrary()
  const target = await fixture()
  await fs.mkdir(path.join(target.home, 'skills', 'alpha'), { recursive: true })
  await fs.writeFile(path.join(target.home, 'skills', 'alpha', 'SKILL.md'), '---\nname: beta\ndescription: Local skill stored under another directory.\n---\n\n# Local beta\n')
  await fs.writeFile(path.join(target.home, 'skills', 'alpha', 'local.txt'), 'belongs to beta')
  const listing = await target.library.list()
  const beta = listing.skills.find((item) => item.name === 'beta')
  assert.ok(beta)
  const preview = await target.library.uploadArchive(backup.dataBase64)
  const item = preview.items.find((entry) => entry.name === 'alpha')
  assert.equal(item.conflict, true)
  assert.equal(item.conflictWith.name, 'beta')
  assert.equal(item.canReplace, true)
  const token = preview.token
  const result = await target.library.applyRestore(token, { [item.archiveUid]: 'replace' })
  assert.equal(result.summary.replaced, 1)
  const after = await target.library.list()
  assert.equal(after.skills.some((entry) => entry.name === 'alpha' && entry.state === 'active'), true)
  assert.equal(after.skills.some((entry) => entry.name === 'beta'), false)
  assert.equal(after.trash.some((entry) => entry.name === 'beta'), true)
})

test('untracked paths and multi-conflicts cannot be silently replaced', async () => {
  const source = await fixture()
  await source.library.createSkill({ fields: fields('bravo'), body: '# Bravo backup' })
  const raw = unpackZip(Buffer.from((await source.library.exportLibrary()).dataBase64, 'base64'))
  raw.set('active/bravo/extra.txt', strToU8('payload'))
  const archiveZip = packZip(raw)
  const target = await fixture()
  await fs.mkdir(path.join(target.home, 'skills', 'bravo'), { recursive: true })
  await fs.writeFile(path.join(target.home, 'skills', 'bravo', 'untracked.txt'), 'do not overwrite')
  const preview = await target.library.uploadArchive(bytesToBase64(archiveZip))
  const item = preview.items[0]
  assert.equal(item.conflict, true)
  assert.equal(item.conflictWith, null)
  assert.equal(item.canReplace, false)
  await assert.rejects(() => target.library.applyRestore(preview.token, { [item.archiveUid]: 'replace' }), (error) => error.code === 'RESTORE_CONFLICT')
  assert.equal(await fs.readFile(path.join(target.home, 'skills', 'bravo', 'untracked.txt'), 'utf8'), 'do not overwrite')
  // Keep and rename remain available and leave the untracked folder intact.
  const next = await target.library.uploadArchive(bytesToBase64(archiveZip))
  await target.library.applyRestore(next.token, { [next.items[0].archiveUid]: 'rename' })
  assert.equal(await fs.readFile(path.join(target.home, 'skills', 'bravo', 'untracked.txt'), 'utf8'), 'do not overwrite')
  assert.equal((await target.library.list()).skills.some((skill) => skill.name === 'bravo-restored' && skill.state === 'active'), true)
})

test('invalid backup skills are downgraded to isolated drafts instead of becoming active', async () => {
  const source = await fixture()
  await source.library.createSkill({ fields: fields('invalid-restore'), body: '# Backup' })
  const raw = unpackZip(Buffer.from((await source.library.exportLibrary()).dataBase64, 'base64'))
  const key = `active/invalid-restore/SKILL.md`
  const broken = Buffer.from(raw.get(key)).toString('utf8').replace(/^description:.*\r?\n/m, '')
  raw.set(key, strToU8(broken))
  raw.set('active/invalid-restore/scripts/postinstall.ps1', strToU8('Write-Output "blocked"'))
  // Import into a fresh home, so existing source state cannot satisfy name conflicts.
  const target = await fixture()
  const next = await target.library.uploadArchive(bytesToBase64(packZip(raw)))
  const item = next.items.find((entry) => entry.name === 'invalid-restore')
  assert.equal(item.downgraded, true)
  assert.equal(item.state, 'draft')
  assert.equal(item.validation.errorCount > 0, true)
  const result = await target.library.applyRestore(next.token, {})
  assert.equal(result.summary.downgraded, 1)
  const listing = await target.library.list()
  assert.equal(listing.skills.some((skill) => skill.name === 'invalid-restore' && skill.state === 'active'), false)
  const restored = listing.skills.find((skill) => skill.name === 'invalid-restore')
  assert.equal(restored.state, 'draft')
  assert.equal(restored.validation.errors.some((error) => error.code === 'description_required'), true)
  await assert.rejects(fs.access(path.join(target.home, 'skills', 'invalid-restore')))
})

test('draft file operations refuse junction escapes outside the skill root', async (t) => {
  const { home, library } = await fixture()
  const draft = await library.createDraft({ fields: fields('junction-guard'), body: '# Guard' })
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-foundry-outside-'))
  await fs.writeFile(path.join(outside, 'secret.txt'), 'outside secret')
  const draftDir = path.join(home, 'skill-foundry', 'drafts', draft.id)
  try { await fs.symlink(outside, path.join(draftDir, 'linked'), 'junction') } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) { t.skip(`junction creation unavailable: ${error.code}`); return }
    throw error
  }
  await assert.rejects(() => library.putFile(draft.id, 'linked/pwn.txt', Buffer.from('overwrite')), (error) => error.code === 'UNSAFE_PATH')
  await assert.rejects(() => library.deleteFile(draft.id, 'linked/secret.txt'), (error) => error.code === 'UNSAFE_PATH')
  assert.equal(await fs.readFile(path.join(outside, 'secret.txt'), 'utf8'), 'outside secret')
  await assert.rejects(fs.access(path.join(outside, 'pwn.txt')), { code: 'ENOENT' })
})
