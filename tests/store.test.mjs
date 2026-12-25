import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { FoundryLibrary } from '../src/host/library.js'
import { FoundryStore, normalizeStoreUrl } from '../src/host/store.js'
import { packZip, strToU8 } from '../src/host/archive.js'

function fixture() {
  const files = new Map([
    ['demo-skill/SKILL.md', strToU8('---\nname: demo-skill\ndescription: Review a local document and return a short checklist.\nlicense: MIT\n---\n\n# Demo\n\nRead the document and return a checklist.\n')],
    ['demo-skill/references/guide.md', strToU8('# Guide\n\nKeep this reference.')],
  ])
  const zip = packZip(files)
  const digest = 'sha256:' + createHash('sha256').update(zip).digest('hex')
  return { zip, digest }
}

function response(body, status = 200, type = 'application/json') {
  const bytes = typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body)
  return new Response(bytes, { status, headers: { 'content-type': type } })
}

async function setup({ digestOverride = null, redirect = null } = {}) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-foundry-store-test-'))
  const library = new FoundryLibrary({ dshHome: home })
  const { zip, digest } = fixture()
  const calls = []
  const item = {
    id: 'demo-skill', name: 'demo-skill', description: 'Review a local document and return a short checklist.',
    publisher: { displayName: 'Demo Publisher' }, tags: ['review'], license: 'MIT', compatibility: 'dsh',
    latestVersion: { version: '1.0.0', digest: digestOverride ?? digest, size: zip.length, publishedAt: '2026-12-25T00:00:00Z' },
    updatedAt: '2026-12-25T00:00:00Z',
  }
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options })
    if (redirect && String(url).includes(redirect.match)) return new Response(null, { status: 302, headers: { location: redirect.location } })
    const parsed = new URL(url)
    if (parsed.pathname === '/api/v1/store') return response({ protocol: 'skill-foundry-store', protocolVersion: '1.0', name: 'Local Test Store', capabilities: { sharing: true } })
    if (parsed.pathname === '/api/v1/skills') return response({ items: [item], nextCursor: null })
    if (parsed.pathname === '/api/v1/skills/demo-skill') return response({ ...item, versions: [item.latestVersion] })
    if (parsed.pathname === '/api/v1/skills/demo-skill/versions/1.0.0') return response({ ...item.latestVersion, license: 'MIT', downloadUrl: '/api/v1/skills/demo-skill/versions/1.0.0/download' })
    if (parsed.pathname === '/api/v1/skills/demo-skill/versions/1.0.0/download') return response(zip, 200, 'application/zip')
    return response({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404)
  }
  const store = new FoundryStore({ library, fetchImpl, now: () => new Date('2026-12-25T01:00:00Z') })
  return { library, store, calls, zip, digest, item }
}

test('store URL validation allows HTTPS and localhost development only', () => {
  assert.equal(normalizeStoreUrl('https://skills.example.com/'), 'https://skills.example.com')
  assert.equal(normalizeStoreUrl('http://127.0.0.1:8787/'), 'http://127.0.0.1:8787')
  assert.throws(() => normalizeStoreUrl('http://skills.example.com'), (error) => error.code === 'STORE_URL_INSECURE')
  assert.throws(() => normalizeStoreUrl(['https://', 'user', ':', 'x', '@skills.example.com'].join('')), (error) => error.code === 'STORE_URL_INVALID')
  assert.throws(() => normalizeStoreUrl('file:///C:/skills'), (error) => error.code === 'STORE_URL_INVALID')
})

test('connect, catalog, detail and install produce a provenance-tracked draft and never publish it', async () => {
  const { library, store, calls, digest, item } = await setup()
  const connected = await store.connect({ url: 'http://127.0.0.1:8787/' })
  assert.equal(connected.url, 'http://127.0.0.1:8787')
  assert.equal(connected.discovery.name, 'Local Test Store')
  assert.equal((await library.getSettings()).storeUrl, 'http://127.0.0.1:8787')
  const listing = await store.list({ q: 'review', tag: 'review', license: 'MIT', compatibility: 'dsh', sort: 'name', limit: 100 })
  assert.equal(listing.items.length, 1)
  assert.equal(listing.nextCursor, null)
  const listUrl = new URL(calls.find((call) => call.url.includes('/api/v1/skills?')).url)
  assert.equal(listUrl.searchParams.get('limit'), '50')
  assert.equal(listUrl.searchParams.get('sort'), 'name')
  assert.equal(listUrl.searchParams.get('q'), 'review')
  const detail = await store.get({ id: item.id })
  assert.equal(detail.name, item.name)
  const result = await store.install({ id: item.id })
  assert.equal(result.draft.state, 'draft')
  assert.equal(result.draft.source.type, 'store')
  assert.equal(result.draft.source.skillId, item.id)
  assert.equal(result.draft.source.version, '1.0.0')
  assert.equal(result.draft.source.digest, digest)
  assert.ok(result.draft.source.snapshotHash)
  assert.equal(result.draft.source.storeUrl, 'http://127.0.0.1:8787')
  assert.equal((await library.get(result.draft.id)).state, 'draft')
  assert.ok((await library.readFile(result.draft.id, 'references/guide.md')).text.includes('Keep this reference'))
  assert.equal((await library.list()).skills.filter((skill) => skill.state === 'active').length, 0)
  assert.ok(calls.every((call) => !call.options.headers.cookie && call.options.credentials === 'omit'))
})

test('a tampered package digest is rejected without creating a draft', async () => {
  const { library, store } = await setup({ digestOverride: 'sha256:' + '0'.repeat(64) })
  await store.connect({ url: 'http://127.0.0.1:8787' })
  await assert.rejects(() => store.install({ id: 'demo-skill' }), (error) => error.code === 'STORE_DIGEST_MISMATCH')
  assert.equal((await library.list()).skills.length, 0)
})

test('cross-origin redirects are refused and nothing is imported', async () => {
  const { library, store } = await setup({ redirect: { match: '/api/v1/skills', location: 'https://evil.example/steal' } })
  await store.connect({ url: 'http://127.0.0.1:8787' })
  await assert.rejects(() => store.list({}), (error) => error.code === 'STORE_REDIRECT_BLOCKED')
  assert.equal((await library.list()).skills.length, 0)
})

test('switching or disconnecting a store leaves installed drafts untouched', async () => {
  const { library, store } = await setup()
  await store.connect({ url: 'http://127.0.0.1:8787' })
  const installed = await store.install({ id: 'demo-skill' })
  await store.disconnect()
  assert.equal((await library.getSettings()).storeUrl, null)
  assert.equal((await library.get(installed.draft.id)).state, 'draft')
  await assert.rejects(() => store.list({}), (error) => error.code === 'STORE_NOT_CONFIGURED')
})
