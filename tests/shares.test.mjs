import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { packZip, strToU8 } from '../src/host/archive.js'
import { FoundryLibrary } from '../src/host/library.js'
import { parseShareUrl, FoundryShares } from '../src/host/shares.js'
import { FoundryStore } from '../src/host/store.js'

const TOKEN = ['share', 'token', 'for', 'testing', 'only', '123456'].join('-')

function fixture() {
  const files = new Map([
    ['shared-skill/SKILL.md', strToU8('---\nname: shared-skill\ndescription: Review a shared file and return a concise checklist.\nlicense: MIT\n---\n\n# Workflow\n\nRead the input and return a checklist.\n')],
    ['shared-skill/references/guide.md', strToU8('# Shared guide')],
  ])
  const bytes = packZip(files)
  return { bytes, digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex') }
}

function response(body, status = 200, type = 'application/json') {
  return new Response(typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body), { status, headers: { 'content-type': type } })
}

async function setup({ state = 'available', digestOverride = null, downloadUrl = null, failDiscovery = false } = {}) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-foundry-share-test-'))
  const library = new FoundryLibrary({ dshHome: home })
  const { bytes, digest } = fixture()
  let downloaded = 0
  const fetchImpl = async (url) => {
    const parsed = new URL(url)
    if (parsed.pathname === '/api/v1/store') {
      if (failDiscovery) return response({ error: { code: 'OFFLINE', message: 'offline' } }, 503)
      return response({ protocol: 'skill-foundry-store', protocolVersion: '1.0', name: 'Share Store' })
    }
    if (parsed.pathname === `/api/v1/shares/${TOKEN}`) return response({
      skill: { id: 'shared-skill', name: 'shared-skill', description: 'Store copy', publisher: { displayName: 'Share Publisher' }, tags: ['review'], license: 'MIT' },
      version: { version: '1.2.0', digest: digestOverride ?? digest, size: bytes.length, publishedAt: '2026-12-25T00:00:00Z', license: 'MIT' },
      state, downloadUrl,
    })
    if (parsed.pathname === `/api/v1/shares/${TOKEN}/download`) { downloaded += 1; return response(bytes, 200, 'application/zip') }
    return response({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404)
  }
  const store = new FoundryStore({ library, fetchImpl })
  const shares = new FoundryShares({ library, store })
  return { library, store, shares, bytes, digest, get downloads() { return downloaded } }
}

test('share URL parsing recognizes landing and API links and rejects unsafe forms', () => {
  const landing = parseShareUrl(`https://store.example.com/s/${TOKEN}`)
  assert.equal(landing.baseUrl, 'https://store.example.com')
  assert.equal(landing.token, TOKEN)
  assert.equal(landing.apiUrl, `https://store.example.com/api/v1/shares/${TOKEN}`)
  const subpath = parseShareUrl(`http://127.0.0.1:8787/store/s/${TOKEN}`)
  assert.equal(subpath.baseUrl, 'http://127.0.0.1:8787/store')
  assert.equal(subpath.apiUrl, `http://127.0.0.1:8787/store/api/v1/shares/${TOKEN}`)
  const api = parseShareUrl(`https://store.example.com/api/v1/shares/${TOKEN}`)
  assert.equal(api.baseUrl, 'https://store.example.com')
  assert.throws(() => parseShareUrl('http://store.example.com/s/' + TOKEN), (error) => error.code === 'STORE_URL_INSECURE')
  assert.throws(() => parseShareUrl(`https://store.example.com/s/${TOKEN}?x=1`), (error) => error.code === 'SHARE_URL_INVALID')
  assert.throws(() => parseShareUrl('https://store.example.com/s/short'), (error) => error.code === 'SHARE_URL_INVALID')
})

test('a cross-store share link previews the target and requires explicit confirmation before switching', async () => {
  const { library, store, shares, bytes } = await setup()
  await store.connect({ url: 'http://127.0.0.1:9000' })
  const url = `http://127.0.0.1:8787/s/${TOKEN}`
  const preview = await shares.parse({ url })
  assert.equal(preview.requiresStoreSwitch, true)
  assert.equal(preview.storeUrl, 'http://127.0.0.1:8787')
  assert.equal(preview.currentStoreUrl, 'http://127.0.0.1:9000')
  assert.equal(preview.skill.name, 'shared-skill')
  assert.equal(preview.version.version, '1.2.0')
  assert.equal(preview.available, true)
  assert.equal((await library.getSettings()).storeUrl, 'http://127.0.0.1:9000', 'preview must not switch the store')
  await assert.rejects(() => shares.import({ url }), (error) => error.code === 'SHARE_STORE_CONFIRM_REQUIRED')
  assert.equal((await library.list()).skills.length, 0)
  const imported = await shares.import({ url, confirmSwitch: true })
  assert.equal(imported.draft.state, 'draft')
  assert.equal(imported.storeSwitched, true)
  assert.equal((await library.getSettings()).storeUrl, 'http://127.0.0.1:8787')
  assert.equal(imported.draft.source.version, '1.2.0')
  assert.equal(imported.draft.source.digest, createHash('sha256').update(bytes).digest('hex').replace(/^/, 'sha256:'))
  assert.equal(imported.draft.source.via, 'share')
  assert.equal((await library.list()).skills.filter((item) => item.state === 'active').length, 0)
})

test('revoked or withdrawn share links and digest mismatches import nothing', async () => {
  const revoked = await setup({ state: 'revoked' })
  const url = `http://127.0.0.1:8787/s/${TOKEN}`
  const preview = await revoked.shares.parse({ url })
  assert.equal(preview.available, false)
  assert.equal(preview.state, 'revoked')
  await assert.rejects(() => revoked.shares.import({ url, confirmSwitch: true }), (error) => error.code === 'SHARE_UNAVAILABLE')
  assert.equal(revoked.downloads, 0)
  assert.equal((await revoked.library.list()).skills.length, 0)

  const tampered = await setup({ digestOverride: 'sha256:' + '0'.repeat(64) })
  await assert.rejects(() => tampered.shares.import({ url, confirmSwitch: true }), (error) => error.code === 'STORE_DIGEST_MISMATCH')
  assert.equal((await tampered.library.list()).skills.length, 0)
})

test('a share download pointing to another origin is rejected before any package import', async () => {
  const ctx = await setup({ downloadUrl: 'https://evil.example/package.zip' })
  const url = `http://127.0.0.1:8787/s/${TOKEN}`
  await assert.rejects(() => ctx.shares.import({ url, confirmSwitch: true }), (error) => error.code === 'STORE_REDIRECT_BLOCKED')
  assert.equal((await ctx.library.list()).skills.length, 0)
})
