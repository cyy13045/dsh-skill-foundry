import { createHash } from 'node:crypto'
import { AppError } from './errors.js'
import { normalizeStoreUrl } from './store.js'

const TOKEN = /^[A-Za-z0-9_-]{16,300}$/
const MAX_PACKAGE_BYTES = 40 * 1024 * 1024

export function parseShareUrl(raw) {
  let url
  try { url = new URL(String(raw ?? '').trim()) } catch { throw new AppError('SHARE_URL_INVALID', 'Paste a valid HTTPS skill share link.', { status: 422 }) }
  if (url.username || url.password || url.search || url.hash) throw new AppError('SHARE_URL_INVALID', 'The share link contains unsupported credentials, query parameters or fragments.', { status: 422 })
  const parts = url.pathname.split('/').filter(Boolean)
  let baseParts, token, directApi = false
  if (parts.length >= 4 && parts.slice(-4, -1).join('/') === 'api/v1/shares') {
    token = parts.at(-1); baseParts = parts.slice(0, -4); directApi = true
  } else if (parts.length >= 2 && ['s', 'shares'].includes(parts.at(-2))) {
    token = parts.at(-1); baseParts = parts.slice(0, -2)
  } else {
    throw new AppError('SHARE_URL_INVALID', 'This is not a recognized Skill Foundry store share link.', { status: 422 })
  }
  if (!TOKEN.test(token)) throw new AppError('SHARE_URL_INVALID', 'The share token is not valid.', { status: 422 })
  const baseUrl = new URL(url.origin)
  baseUrl.pathname = baseParts.length ? `/${baseParts.join('/')}` : ''
  const base = normalizeStoreUrl(baseUrl.toString())
  const apiUrl = directApi ? `${url.origin}${url.pathname}` : `${base}/api/v1/shares/${encodeURIComponent(token)}`
  const downloadUrl = directApi ? apiUrl.replace(/\/$/, '') + '/download' : `${base}/api/v1/shares/${encodeURIComponent(token)}/download`
  return { token, baseUrl: base, apiUrl, downloadUrl }
}

export class FoundryShares {
  constructor({ library, store } = {}) {
    this.library = library
    this.store = store
  }

  _normalize(data, link, currentUrl) {
    if (!data || typeof data !== 'object' || !data.skill || typeof data.skill !== 'object' || !data.version || typeof data.version !== 'object') {
      throw new AppError('SHARE_PROTOCOL_INVALID', 'The share service returned an unexpected response.', { status: 502 })
    }
    const { skill, version } = data
    if (typeof skill.id !== 'string' || typeof skill.name !== 'string' || typeof version.version !== 'string' || typeof version.digest !== 'string' || !/^sha256:[0-9a-f]{64}$/i.test(version.digest)) {
      throw new AppError('SHARE_PROTOCOL_INVALID', 'The share metadata is incomplete or has an invalid digest.', { status: 502 })
    }
    const state = typeof data.state === 'string' ? data.state : 'available'
    return {
      token: link.token, storeUrl: link.baseUrl, available: state === 'available', state,
      skill: { id: skill.id, name: skill.name, description: skill.description ?? '', publisher: skill.publisher ?? { displayName: '' }, tags: Array.isArray(skill.tags) ? skill.tags : [], license: skill.license ?? '', compatibility: skill.compatibility ?? '', localized: skill.localized },
      version: { version: version.version, digest: version.digest.toLowerCase(), size: Number.isFinite(version.size) ? version.size : null, publishedAt: version.publishedAt ?? null, license: version.license ?? skill.license ?? '', compatibility: version.compatibility ?? skill.compatibility ?? '' },
      requiresStoreSwitch: !currentUrl || currentUrl !== link.baseUrl,
      currentStoreUrl: currentUrl ?? null,
    }
  }

  async parse({ url } = {}, signal) {
    const link = parseShareUrl(url)
    const data = await this.store._request(link.apiUrl, { signal })
    const settings = await this.library.getSettings()
    return this._normalize(data, link, settings.storeUrl ?? null)
  }

  async import({ url, confirmSwitch = false } = {}, signal) {
    const link = parseShareUrl(url)
    const settings = await this.library.getSettings()
    const currentUrl = settings.storeUrl ?? null
    const requiresStoreSwitch = !currentUrl || currentUrl !== link.baseUrl
    if (requiresStoreSwitch && !confirmSwitch) {
      throw new AppError('SHARE_STORE_CONFIRM_REQUIRED', 'This share link belongs to a different store. Confirm the target store address before importing.', { status: 409, details: { targetStoreUrl: link.baseUrl, currentStoreUrl: currentUrl } })
    }
    if (requiresStoreSwitch) await this.store.connect({ url: link.baseUrl }, signal)
    const raw = await this.store._request(link.apiUrl, { signal })
    const info = this._normalize(raw, link, link.baseUrl)
    if (!info.available) throw new AppError('SHARE_UNAVAILABLE', 'This share link is revoked or its version is no longer available. Nothing was imported.', { status: 410, details: { state: info.state } })
    const downloadUrl = raw.downloadUrl ? new URL(raw.downloadUrl, `${link.baseUrl}/`).toString() : link.downloadUrl
    if (new URL(downloadUrl).origin !== new URL(link.baseUrl).origin) throw new AppError('STORE_REDIRECT_BLOCKED', 'The share download points to another origin.', { status: 502 })
    const { bytes } = await this.store._request(downloadUrl, { signal, json: false, timeoutMs: 60000, maxBytes: MAX_PACKAGE_BYTES })
    const actual = createHash('sha256').update(bytes).digest('hex')
    if (actual !== info.version.digest.slice('sha256:'.length)) throw new AppError('STORE_DIGEST_MISMATCH', 'The downloaded package does not match the share digest. Nothing was imported.', { status: 422 })
    if (Number.isFinite(info.version.size) && info.version.size !== bytes.length) throw new AppError('STORE_SIZE_MISMATCH', 'The downloaded package size does not match the share metadata.', { status: 422 })
    const draft = await this.library.importSkillArchive(bytes, {
      importedFrom: 'share',
      source: { type: 'store', storeUrl: link.baseUrl, skillId: info.skill.id, version: info.version.version, digest: info.version.digest, license: info.version.license, compatibility: info.version.compatibility, via: 'share', installedAt: new Date().toISOString() },
    })
    if (info.skill.name && draft.name !== info.skill.name) {
      await this.library.deleteRecord(draft.id)
      await this.library.deleteRecord(draft.id, { permanent: true })
      throw new AppError('STORE_PACKAGE_MISMATCH', 'The downloaded package does not match the shared skill.', { status: 422 })
    }
    return { draft, share: info, storeSwitched: requiresStoreSwitch }
  }
}
