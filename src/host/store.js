import { createHash, randomUUID } from 'node:crypto'
import { AppError } from './errors.js'

const PROTOCOL = 'skill-foundry-store'
const MAX_JSON_BYTES = 2 * 1024 * 1024
const MAX_PACKAGE_BYTES = 40 * 1024 * 1024
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

function localStore(raw) {
  let url
  try { url = new URL(String(raw ?? '').trim()) } catch { throw new AppError('STORE_URL_INVALID', 'Enter a valid store address.', { status: 422 }) }
  if (url.username || url.password || url.hash || url.search) throw new AppError('STORE_URL_INVALID', 'The store address cannot contain credentials, a query or a fragment.', { status: 422 })
  if (!['https:', 'http:'].includes(url.protocol)) throw new AppError('STORE_URL_INVALID', 'The store must use HTTPS.', { status: 422 })
  if (url.protocol === 'http:' && !LOOPBACK.has(url.hostname.toLowerCase())) throw new AppError('STORE_URL_INSECURE', 'Use HTTPS for a remote store. HTTP is allowed only for localhost development.', { status: 422 })
  url.hash = ''; url.search = ''
  return url.toString().replace(/\/+$/, '')
}

export function normalizeStoreUrl(raw) {
  return localStore(raw)
}

function sameOrigin(a, b) {
  const left = new URL(a); const right = new URL(b)
  return left.protocol === right.protocol && left.host === right.host
}

async function readLimited(response, maxBytes) {
  const length = Number(response.headers.get('content-length'))
  if (Number.isFinite(length) && length > maxBytes) throw new AppError('STORE_RESPONSE_TOO_LARGE', 'The store response is larger than allowed.', { status: 502 })
  if (!response.body) return Buffer.alloc(0)
  const chunks = []
  let total = 0
  for await (const chunk of response.body) {
    total += chunk.byteLength
    if (total > maxBytes) throw new AppError('STORE_RESPONSE_TOO_LARGE', 'The store response is larger than allowed.', { status: 502 })
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks, total)
}

function combineSignals(signal, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

export class FoundryStore {
  constructor({ library, ai = null, fetchImpl = globalThis.fetch, now = () => new Date(), idGenerator = () => randomUUID() } = {}) {
    this.library = library
    this.ai = ai
    this.fetch = fetchImpl
    this.now = now
    this.idGenerator = idGenerator
    this.discoveries = new Map()
  }

  async _request(url, { signal, timeoutMs = 15000, maxBytes = MAX_JSON_BYTES, json = true, redirects = 0 } = {}) {
    let response
    try {
      response = await this.fetch(url, {
        method: 'GET',
        redirect: 'manual',
        credentials: 'omit',
        headers: { accept: json ? 'application/json' : 'application/zip, application/octet-stream', 'user-agent': 'dsh-skill-foundry/0.2' },
        signal: combineSignals(signal, timeoutMs),
      })
    } catch (error) {
      if (signal?.aborted) throw new AppError('AI_ABORTED', 'The request was cancelled.', { status: 499 })
      if (error?.name === 'TimeoutError') throw new AppError('STORE_TIMEOUT', 'The store did not respond in time.', { status: 504 })
      throw new AppError('STORE_UNREACHABLE', 'Could not reach the configured store.', { status: 502, details: { cause: String(error?.cause?.code ?? error?.message ?? error).slice(0, 120) } })
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location || redirects >= 3) throw new AppError('STORE_REDIRECT_INVALID', 'The store redirected too many times or without a target.', { status: 502 })
      const next = new URL(location, url).toString()
      if (!sameOrigin(next, url)) throw new AppError('STORE_REDIRECT_BLOCKED', 'The store redirected to another origin.', { status: 502 })
      return this._request(next, { signal, timeoutMs, maxBytes, json, redirects: redirects + 1 })
    }
    let bytes
    try { bytes = await readLimited(response, maxBytes) } catch (error) {
      if (error instanceof AppError) throw error
      if (error?.name === 'TimeoutError') throw new AppError('STORE_TIMEOUT', 'The store did not respond in time.', { status: 504 })
      throw new AppError('STORE_UNREACHABLE', 'The store response was interrupted.', { status: 502 })
    }
    if (!response.ok) {
      let info = null
      try { info = JSON.parse(bytes.toString('utf8'))?.error ?? null } catch {}
      if (response.status === 404) throw new AppError('STORE_NOT_FOUND', 'The store could not find that item.', { status: 404, details: { storeCode: info?.code } })
      if (response.status === 410) throw new AppError('STORE_UNAVAILABLE', 'This item is no longer available from the store.', { status: 410, details: { storeCode: info?.code } })
      if (response.status === 429) throw new AppError('STORE_RATE_LIMITED', 'The store is rate limiting requests. Try again later.', { status: 429 })
      throw new AppError('STORE_ERROR', info?.message ? String(info.message).slice(0, 300) : `The store returned HTTP ${response.status}.`, { status: 502, details: { httpStatus: response.status, storeCode: info?.code } })
    }
    if (json) {
      const type = String(response.headers.get('content-type') ?? '').toLowerCase()
      if (!type.includes('application/json')) throw new AppError('STORE_PROTOCOL_INVALID', 'The store returned a non-JSON response.', { status: 502 })
      try { return JSON.parse(bytes.toString('utf8')) } catch { throw new AppError('STORE_PROTOCOL_INVALID', 'The store returned invalid JSON.', { status: 502 }) }
    }
    return { bytes, headers: response.headers }
  }

  async _discover(base, signal) {
    const cached = this.discoveries.get(base)
    if (cached) return cached
    const doc = await this._request(`${base}/api/v1/store`, { signal })
    if (!doc || doc.protocol !== PROTOCOL || typeof doc.protocolVersion !== 'string' || !doc.protocolVersion.startsWith('1.')) {
      throw new AppError('STORE_PROTOCOL_UNSUPPORTED', 'This address does not speak a supported Skill Foundry store protocol.', { status: 422 })
    }
    if (typeof doc.name !== 'string' || !doc.name.trim()) throw new AppError('STORE_PROTOCOL_INVALID', 'The store discovery document has no name.', { status: 502 })
    this.discoveries.set(base, doc)
    return doc
  }

  async getConfig() {
    const settings = await this.library.getSettings()
    const url = settings.storeUrl ?? null
    const trustedStores = settings.trustedStores ?? []
    return { url, trusted: Boolean(url && trustedStores.includes(url)), trustedStores, autoAiReview: settings.autoAiReview === true }
  }

  async setPolicy({ storeUrl, trusted, autoAiReview } = {}) {
    const normalizedUrl = storeUrl !== undefined ? localStore(storeUrl) : undefined
    const settings = await this.library.setStorePolicy({ storeUrl: normalizedUrl, trusted, autoAiReview })
    const url = settings.storeUrl ?? null
    return { url, trusted: Boolean(url && settings.trustedStores.includes(url)), trustedStores: settings.trustedStores, autoAiReview: settings.autoAiReview }
  }

  async connect({ url, trusted } = {}, signal) {
    const base = localStore(url)
    if (trusted !== undefined && typeof trusted !== 'boolean') throw new AppError('STORE_POLICY_INVALID', 'Store trust must be a boolean.', { status: 422 })
    const discovery = await this._discover(base, signal)
    await this.library.setStoreUrl(base)
    if (trusted !== undefined) await this.library.setStorePolicy({ storeUrl: base, trusted })
    return { ...(await this.getConfig()), discovery }
  }

  async disconnect() {
    await this.library.setStoreUrl(null)
    return this.getConfig()
  }

  async _base() {
    const settings = await this.library.getSettings()
    if (!settings.storeUrl) throw new AppError('STORE_NOT_CONFIGURED', 'Configure a store address first.', { status: 409 })
    return settings.storeUrl
  }

  async list(params = {}, signal) {
    const base = await this._base()
    const discovery = await this._discover(base, signal)
    const query = new URLSearchParams()
    const set = (key, value) => { if (typeof value === 'string' && value.trim()) query.set(key, value.trim()) }
    set('q', params.q); set('tag', params.tag); set('license', params.license); set('compatibility', params.compatibility); set('cursor', params.cursor)
    if (['relevance', 'updated', 'name'].includes(params.sort)) query.set('sort', params.sort)
    const limit = Number(params.limit)
    if (Number.isInteger(limit)) query.set('limit', String(Math.max(1, Math.min(50, limit))))
    const suffix = query.toString()
    const data = await this._request(`${base}/api/v1/skills${suffix ? `?${suffix}` : ''}`, { signal })
    if (!data || !Array.isArray(data.items) || !(data.nextCursor === null || data.nextCursor === undefined || typeof data.nextCursor === 'string')) {
      throw new AppError('STORE_PROTOCOL_INVALID', 'The store catalog response has an unexpected shape.', { status: 502 })
    }
    return { store: discovery, items: data.items, nextCursor: data.nextCursor ?? null }
  }

  async get({ id } = {}, signal) {
    if (typeof id !== 'string' || !id.trim()) throw new AppError('STORE_ITEM_REQUIRED', 'Choose a store skill.', { status: 422 })
    const base = await this._base()
    const data = await this._request(`${base}/api/v1/skills/${encodeURIComponent(id)}`, { signal })
    if (!data || typeof data.id !== 'string' || typeof data.name !== 'string' || !Array.isArray(data.versions)) {
      throw new AppError('STORE_PROTOCOL_INVALID', 'The store detail response has an unexpected shape.', { status: 502 })
    }
    return { ...data, storeUrl: base }
  }

  async downloadVersion({ id, version } = {}, signal) {
    const base = await this._base()
    const detail = await this.get({ id }, signal)
    const wanted = typeof version === 'string' && version ? version : detail.latestVersion?.version
    if (!wanted) throw new AppError('STORE_VERSION_REQUIRED', 'This store item has no published version.', { status: 409 })
    let meta = detail.versions.find((item) => item?.version === wanted)
    if (!meta) meta = await this._request(`${base}/api/v1/skills/${encodeURIComponent(id)}/versions/${encodeURIComponent(wanted)}`, { signal })
    if (!meta || meta.version !== wanted || typeof meta.digest !== 'string' || !/^sha256:[0-9a-f]{64}$/i.test(meta.digest)) {
      throw new AppError('STORE_PROTOCOL_INVALID', 'The store version metadata has no valid digest.', { status: 502 })
    }
    const downloadUrl = meta.downloadUrl
      ? new URL(meta.downloadUrl, `${base}/`).toString()
      : `${base}/api/v1/skills/${encodeURIComponent(id)}/versions/${encodeURIComponent(wanted)}/download`
    if (!sameOrigin(downloadUrl, base)) throw new AppError('STORE_REDIRECT_BLOCKED', 'The package download points to another origin.', { status: 502 })
    const { bytes } = await this._request(downloadUrl, { signal, json: false, timeoutMs: 60000, maxBytes: MAX_PACKAGE_BYTES })
    const actual = createHash('sha256').update(bytes).digest('hex')
    const expected = meta.digest.slice('sha256:'.length).toLowerCase()
    if (actual !== expected) throw new AppError('STORE_DIGEST_MISMATCH', 'The downloaded package does not match its published digest. Nothing was imported.', { status: 422 })
    if (Number.isFinite(meta.size) && meta.size !== bytes.length) throw new AppError('STORE_SIZE_MISMATCH', 'The downloaded package size does not match its published metadata.', { status: 422 })
    return {
      bytes, detail, meta, base,
      source: {
        type: 'store', storeUrl: base, skillId: detail.id, version: wanted, digest: meta.digest.toLowerCase(),
        license: meta.license ?? detail.license ?? '', compatibility: meta.compatibility ?? detail.compatibility ?? '',
        installedAt: this.now().toISOString(),
      },
    }
  }

  async install({ id, version, locale = 'zh' } = {}, signal) {
    const initialSettings = await this.library.getSettings()
    const { bytes, detail, meta, base, source } = await this.downloadVersion({ id, version }, signal)
    const draft = await this.library.importSkillArchive(bytes, {
      importedFrom: 'store',
      source,
    })
    if (detail.name && draft.name !== detail.name) {
      await this.library.deleteRecord(draft.id)
      await this.library.deleteRecord(draft.id, { permanent: true })
      throw new AppError('STORE_PACKAGE_MISMATCH', 'The downloaded package name does not match the store catalog.', { status: 422 })
    }
    const expectedContentHash = draft.contentHash
    // Bind publication to the archive that was actually imported, not a later
    // disk read that could already contain concurrent changes.
    const expectedPackageHash = typeof draft.source?.snapshotHash === 'string'
      ? draft.source.snapshotHash
      : await this.library.getPackageHash(draft.id)
    const initialAutoReview = initialSettings.autoAiReview === true
    let review = null
    let reviewFailed = false
    if (initialAutoReview) {
      if (this.ai?.reviewForImport) {
        try {
          review = await this.ai.reviewForImport({ id: draft.id, locale, signal })
        } catch (error) {
          if (signal?.aborted || error?.code === 'AI_ABORTED') throw error
          reviewFailed = true
          review = { verdict: 'hold', summary: String(error?.message ?? error).slice(0, 300), reasons: [], report: '', error: { code: error?.code ?? 'AI_FAILED', message: String(error?.message ?? error).slice(0, 300) } }
        }
      } else {
        reviewFailed = true
        review = { verdict: 'hold', summary: 'Automatic AI review is not available.', reasons: [], report: '', error: { code: 'NO_MODEL', message: 'Automatic AI review is not available.' } }
      }
    }

    // Trust and automatic review are re-read after the network/model work so a
    // policy change made while the install was in flight takes effect before
    // anything can be auto-published.
    const finalSettings = await this.library.getSettings()
    const storeStillCurrent = finalSettings.storeUrl === base
    const trusted = storeStillCurrent && (finalSettings.trustedStores ?? []).includes(base)
    const autoReview = storeStillCurrent && finalSettings.autoAiReview === true

    const errorCount = Array.isArray(draft.validation.errors) ? draft.validation.errors.length : (draft.validation.errorCount ?? 0)
    const warningCount = Array.isArray(draft.validation.warnings) ? draft.validation.warnings.length : (draft.validation.warningCount ?? 0)
    const hasErrors = errorCount > 0
    const hasWarnings = warningCount > 0
    const reviewPassed = !autoReview || review?.verdict === 'pass'

    const canPublish = (trusted || autoReview) && !hasErrors && (trusted || !hasWarnings) && reviewPassed
    let outcome = 'draft_untrusted'
    let publishError = null
    let current = draft
    if (canPublish) {
      try {
        current = await this.library.publishDraft(draft.id, {
          replace: false,
          acknowledgeWarnings: trusted,
          expectedContentHash,
          expectedPackageHash,
        })
        outcome = review ? 'enabled_reviewed' : 'enabled_trusted'
      } catch (error) {
        if (signal?.aborted) throw error
        publishError = { code: error?.code ?? 'PUBLISH_FAILED', message: String(error?.message ?? error).slice(0, 300) }
        current = await this.library.get(draft.id)
        outcome = error?.code === 'NAME_CONFLICT' ? 'draft_conflict' : error?.code === 'VALIDATION_FAILED' ? 'draft_validation' : error?.code === 'WARNINGS_NEED_ACK' ? 'draft_warnings' : 'draft_publish_failed'
      }
    } else if (reviewFailed) {
      outcome = 'draft_review_failed'
    } else if (hasErrors) {
      outcome = 'draft_validation'
    } else if (review && review.verdict === 'reject') {
      outcome = 'draft_review_reject'
    } else if (review && (review.verdict !== 'pass' || hasWarnings)) {
      outcome = review.verdict === 'pass' && hasWarnings ? 'draft_warnings' : 'draft_review_hold'
    }
    return {
      draft: current,
      skill: current,
      enabled: current.state === 'active',
      trusted,
      autoReview,
      outcome,
      review,
      ...(publishError ? { publishError } : {}),
      version: { ...meta, downloadUrl: undefined },
      store: { url: base, name: (await this._discover(base, signal)).name },
    }
  }
}
