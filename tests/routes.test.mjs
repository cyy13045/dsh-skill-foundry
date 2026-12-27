import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { FoundryLibrary } from '../src/host/library.js'
import { createHealthResource, createRpcHandler } from '../src/host/routes.js'

class MockResponse extends EventEmitter {
  constructor() {
    super()
    this.writableEnded = false
    this.status = null
    this.headers = {}
    this.body = ''
  }
  setHeader(name, value) { this.headers[name.toLowerCase()] = value }
  writeHead(status, headers) { this.status = status; this.headers = { ...this.headers, ...headers } }
  end(chunk = '') { this.body += String(chunk); this.writableEnded = true }
  json() { return JSON.parse(this.body) }
}

function call(handler, { method = 'POST', headers = {}, body, principal = { kind: 'owner' } } = {}) {
  const defaults = { 'content-type': 'application/json', host: '127.0.0.1:55438', origin: 'http://127.0.0.1:55438' }
  const req = Readable.from(body == null ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))])
  req.method = method
  req.headers = { ...defaults, ...headers }
  const res = new MockResponse()
  return handler(req, res, { principal }).then(() => res)
}

async function setup() {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-foundry-routes-'))
  const library = new FoundryLibrary({ dshHome: home })
  const handler = createRpcHandler({ ctx: {}, library, ai: {} })
  return { home, handler }
}

test('RPC handler enforces owner, JSON, method, origin and cross-site checks before dispatch', async () => {
  const { handler } = await setup()
  let res = await call(handler, { method: 'GET' })
  assert.equal(res.status, 405)
  assert.equal(res.json().error.code, 'METHOD_NOT_ALLOWED')
  res = await call(handler, { principal: { kind: 'guest' }, body: { action: 'library.list' } })
  assert.equal(res.status, 403)
  assert.equal(res.json().error.code, 'OWNER_REQUIRED')
  res = await call(handler, { principal: null, body: { action: 'library.list' } })
  assert.equal(res.status, 403)
  res = await call(handler, { headers: { 'content-type': 'text/plain' }, body: '{}' })
  assert.equal(res.status, 415)
  assert.equal(res.json().error.code, 'JSON_REQUIRED')
  res = await call(handler, { headers: { origin: 'http://evil.example' }, body: { action: 'library.list' } })
  assert.equal(res.status, 403)
  assert.equal(res.json().error.code, 'ORIGIN_MISMATCH')
  res = await call(handler, { headers: { 'sec-fetch-site': 'cross-site' }, body: { action: 'library.list' } })
  assert.equal(res.status, 403)
  assert.equal(res.json().error.code, 'CROSS_SITE_BLOCKED')
})

test('RPC handler parses JSON, maps domain errors, and returns owner library data', async () => {
  const { handler } = await setup()
  let res = await call(handler, { body: '{broken' })
  assert.equal(res.status, 400)
  assert.equal(res.json().error.code, 'JSON_INVALID')
  res = await call(handler, { body: { action: 'no.such.action', payload: {} } })
  assert.equal(res.status, 404)
  assert.equal(res.json().error.code, 'UNKNOWN_ACTION')
  res = await call(handler, { body: { action: 'skill.get', payload: { id: 'missing' } } })
  assert.equal(res.status, 404)
  assert.equal(res.json().error.code, 'SKILL_NOT_FOUND')
  assert.equal(res.headers['cache-control'], 'no-store')
  res = await call(handler, { body: { action: 'library.list', payload: {} } })
  assert.equal(res.status, 200)
  assert.equal(res.json().ok, true)
  assert.equal(res.json().data.counts.active, 0)
  assert.equal(res.json().data.counts.drafts, 0)
})

test('bulk reports partial failures with structured errors and the health resource stays local', async () => {
  const { home, handler } = await setup()
  await fs.mkdir(path.join(home, 'skills'), { recursive: true })
  await fs.writeFile(path.join(home, 'skills', 'route-skill.md'), '---\nname: route-skill\ndescription: A native flat skill used by the route test.\n---\n\n# Route\n')
  let res = await call(handler, { body: { action: 'library.list', payload: {} } })
  const id = res.json().data.skills[0].id
  res = await call(handler, { body: { action: 'bulk', payload: { ids: [id, 'missing'], operation: 'disable' } } })
  assert.equal(res.status, 200)
  const summary = res.json().data
  assert.equal(summary.succeeded, 1)
  assert.equal(summary.failed, 1)
  assert.equal(summary.results[1].error.code, 'SKILL_NOT_FOUND')
  const health = await createHealthResource()()
  assert.equal(health.status, 200)
  assert.equal((await health.json()).ok, true)
})

test('store policy and install routes delegate to store policy settings', async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-foundry-store-route-'))
  const library = new FoundryLibrary({ dshHome: home })
  const calls = []
  const store = {
    getConfig: async () => ({ url: null, trusted: false, autoAiReview: false }),
    setPolicy: async (payload) => { calls.push(payload); return { url: null, trusted: false, autoAiReview: payload.autoAiReview } },
  }
  const handler = createRpcHandler({ ctx: {}, library, ai: {}, store })
  const res = await call(handler, { body: { action: 'store.setPolicy', payload: { autoAiReview: true } } })
  assert.equal(res.status, 200)
  assert.equal(res.json().data.autoAiReview, true)
  assert.deepEqual(calls, [{ autoAiReview: true }])
})
