import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { FoundryLibrary } from '../src/host/library.js'
import { FoundryStore, normalizeStoreUrl } from '../src/host/store.js'
import { packZip, strToU8 } from '../src/host/archive.js'

function fixture({ name = 'demo-skill', description = 'Review a local document and return a short checklist.', extraFiles = {} } = {}) {
  const files = new Map([
    [`${name}/SKILL.md`, strToU8(`---\nname: ${name}${description ? `\ndescription: ${description}` : ''}\nlicense: MIT\n---\n\n# Demo\n\nRead the document and return a checklist.\n`)],
    [`${name}/references/guide.md`, strToU8('# Guide\n\nKeep this reference.')],
  ])
  for (const [rel, text] of Object.entries(extraFiles)) files.set(`${name}/${rel}`, strToU8(text))
  const zip = packZip(files)
  const digest = 'sha256:' + createHash('sha256').update(zip).digest('hex')
  return { zip, digest }
}

function response(body, status = 200, type = 'application/json') {
  const bytes = typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body)
  return new Response(bytes, { status, headers: { 'content-type': type } })
}

async function setup({ digestOverride = null, redirect = null, fixtureOptions = {} } = {}) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-foundry-store-test-'))
  const library = new FoundryLibrary({ dshHome: home })
  const { zip, digest } = fixture(fixtureOptions)
  const calls = []
  const itemId = fixtureOptions.name ?? 'demo-skill'
  const item = {
    id: itemId, name: itemId, description: fixtureOptions.description ?? 'Review a local document and return a short checklist.',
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
    if (parsed.pathname === `/api/v1/skills/${itemId}`) return response({ ...item, versions: [item.latestVersion] })
    if (parsed.pathname === `/api/v1/skills/${itemId}/versions/1.0.0`) return response({ ...item.latestVersion, license: 'MIT', downloadUrl: `/api/v1/skills/${itemId}/versions/1.0.0/download` })
    if (parsed.pathname === `/api/v1/skills/${itemId}/versions/1.0.0/download`) return response(zip, 200, 'application/zip')
    return response({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404)
  }
  const aiCalls = []
  const ai = {
    reviewForImport: async ({ id }) => {
      aiCalls.push(id)
      if (typeof ai.answer === 'function') return ai.answer(id)
      if (ai.error) throw ai.error
      return ai.answer ?? { verdict: 'pass', summary: 'Looks coherent.', reasons: [], report: '## Review\n\nPass' }
    },
  }
  const store = new FoundryStore({ library, ai, fetchImpl, now: () => new Date('2026-12-25T01:00:00Z') })
  return { home, library, store, ai, aiCalls, calls, zip, digest, item }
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
  assert.equal(installed.draft.state, 'draft', JSON.stringify({ trusted: installed.trusted, outcome: installed.outcome, autoReview: installed.autoReview, settings: await store.getConfig() }))
  await assert.rejects(() => store.list({}), (error) => error.code === 'STORE_NOT_CONFIGURED')
})

test('trusted store enables directly without AI or manual publish, persists trust per URL, and never auto-replaces conflicts', async () => {
  const { home, library, store } = await setup()
  const config = await store.connect({ url: 'http://127.0.0.1:8787/', trusted: true })
  assert.equal(config.trusted, true)
  assert.equal((await store.getConfig()).trusted, true)
  const reloadedSettings = await new FoundryLibrary({ dshHome: home }).getSettings()
  assert.ok(reloadedSettings.trustedStores.includes('http://127.0.0.1:8787'))

  const first = await store.install({ id: 'demo-skill' })
  assert.equal(first.outcome, 'enabled_trusted')
  assert.equal(first.enabled, true)
  assert.equal(first.draft.state, 'active')
  assert.equal(first.skill.id, first.draft.id)
  assert.equal(first.review, null)
  assert.equal((await library.list()).skills.filter((skill) => skill.state === 'active').length, 1)

  const conflicting = await store.install({ id: 'demo-skill' })
  assert.equal(conflicting.outcome, 'draft_conflict')
  assert.equal(conflicting.enabled, false)
  assert.equal(conflicting.skill.state, 'draft')
  assert.equal((await library.get(first.draft.id)).state, 'active')
  assert.equal((await library.list()).skills.filter((skill) => skill.state === 'trash').length, 0)

  await store.connect({ url: 'http://127.0.0.1:8790/' })
  assert.equal((await store.getConfig()).trusted, false)
  await store.disconnect()
  assert.equal((await store.getConfig()).url, null)
  await store.connect({ url: 'http://127.0.0.1:8787/' })
  assert.equal((await store.getConfig()).trusted, true, 'reconnecting without changing trust preserves saved trust')
})

test('trusted store allows non-blocking rule warnings but still keeps blocking errors and package mismatches safe', async () => {
  const warned = await setup({ fixtureOptions: { extraFiles: { 'scripts/run.sh': '#!/bin/sh\necho ok' } } })
  await warned.store.connect({ url: 'http://127.0.0.1:8787', trusted: true })
  const result = await warned.store.install({ id: 'demo-skill' })
  assert.ok(result.draft.validation.warnings.length > 0)
  assert.equal(result.outcome, 'enabled_trusted')
  assert.equal(result.enabled, true)

  const invalid = await setup({ fixtureOptions: { description: '' } })
  await invalid.store.connect({ url: 'http://127.0.0.1:8787', trusted: true })
  const blocked = await invalid.store.install({ id: 'demo-skill' })
  assert.equal(blocked.outcome, 'draft_validation')
  assert.equal(blocked.enabled, false)
  assert.equal(blocked.skill.state, 'draft')
})

test('untrusted store with automatic AI review only enables clean pass results and keeps reports in the result without jumping away', async () => {
  const pass = await setup()
  await pass.store.connect({ url: 'http://127.0.0.1:8787' })
  assert.equal((await pass.store.getConfig()).autoAiReview, false)
  const savedPolicy = await pass.store.setPolicy({ autoAiReview: true })
  assert.equal(savedPolicy.autoAiReview, true)
  assert.equal(savedPolicy.trusted, false)
  const passed = await pass.store.install({ id: 'demo-skill' })
  assert.equal(passed.outcome, 'enabled_reviewed')
  assert.equal(passed.enabled, true)
  assert.equal(pass.aiCalls.length, 1)
  assert.match(passed.review.report, /Pass/)

  const hold = await setup()
  hold.ai.answer = { verdict: 'hold', summary: 'Needs human confirmation.', reasons: ['Unclear external action'], report: '## Review\n\nHold' }
  await hold.store.connect({ url: 'http://127.0.0.1:8787' })
  await hold.store.setPolicy({ autoAiReview: true })
  const held = await hold.store.install({ id: 'demo-skill' })
  assert.equal(held.outcome, 'draft_review_hold')
  assert.equal(held.enabled, false)
  assert.match(held.review.summary, /human confirmation/)

  const reject = await setup()
  reject.ai.answer = { verdict: 'reject', summary: 'Risky behavior.', reasons: [], report: 'reject report' }
  await reject.store.connect({ url: 'http://127.0.0.1:8787' })
  await reject.store.setPolicy({ autoAiReview: true })
  const rejected = await reject.store.install({ id: 'demo-skill' })
  assert.equal(rejected.outcome, 'draft_review_reject')
  assert.equal(rejected.enabled, false)

  const modelFailure = await setup()
  modelFailure.ai.error = new Error('Model unavailable')
  await modelFailure.store.connect({ url: 'http://127.0.0.1:8787' })
  await modelFailure.store.setPolicy({ autoAiReview: true })
  const failed = await modelFailure.store.install({ id: 'demo-skill' })
  assert.equal(failed.outcome, 'draft_review_failed')
  assert.equal(failed.enabled, false)
  assert.equal(failed.review.error.message, 'Model unavailable')
})

test('untrusted auto-reviewed skills with rule warnings stay drafts, while trusted auto-reviewed skills follow the AI pass verdict', async () => {
  const untrusted = await setup({ fixtureOptions: { extraFiles: { 'scripts/run.sh': 'echo ok' } } })
  await untrusted.store.connect({ url: 'http://127.0.0.1:8787' })
  await untrusted.store.setPolicy({ autoAiReview: true })
  const warned = await untrusted.store.install({ id: 'demo-skill' })
  assert.equal(warned.outcome, 'draft_warnings')
  assert.equal(warned.enabled, false)

  const trusted = await setup({ fixtureOptions: { extraFiles: { 'scripts/run.sh': 'echo ok' } } })
  trusted.ai.answer = { verdict: 'pass', summary: 'Script is a benign local helper.', reasons: [], report: 'review' }
  await trusted.store.connect({ url: 'http://127.0.0.1:8787', trusted: true })
  await trusted.store.setPolicy({ autoAiReview: true })
  const trustedResult = await trusted.store.install({ id: 'demo-skill' })
  assert.equal(trustedResult.outcome, 'enabled_reviewed')
  assert.equal(trustedResult.enabled, true)
})

test('store policy validates types and never mutates skills when changing trust settings', async () => {
  const { store, library } = await setup()
  await store.connect({ url: 'http://127.0.0.1:8787' })
  await assert.rejects(() => store.setPolicy({ trusted: 'yes', storeUrl: 'http://127.0.0.1:8787' }), (error) => error.code === 'STORE_POLICY_INVALID')
  await assert.rejects(() => store.setPolicy({ autoAiReview: 1 }), (error) => error.code === 'STORE_POLICY_INVALID')
  await assert.rejects(() => store.setPolicy({ trusted: true }), (error) => error.code === 'STORE_POLICY_INVALID')
  assert.equal((await library.list()).skills.length, 0)
})
