export class RpcError extends Error {
  constructor(code, message, details, status) {
    super(message || code)
    this.name = 'RpcError'
    this.code = code || 'UNKNOWN'
    this.details = details
    this.status = status || 0
  }
}

export async function rpc(action, payload = {}, signal) {
  let response
  try {
    response = await fetch(new URL('api/skill-foundry/rpc', document.baseURI), {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, payload }),
      ...(signal ? { signal } : {}),
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new RpcError('NETWORK', 'Could not reach the DSH Host.', undefined, 0)
  }
  let body
  try { body = await response.json() } catch { body = null }
  if (!response.ok || !body?.ok) {
    const info = body?.error
    throw new RpcError(info?.code || `HTTP_${response.status}`, info?.message || `HTTP ${response.status}`, info?.details, response.status)
  }
  return body.data
}

export function errorText(t, error) {
  if (error?.name === 'AbortError') return ''
  const code = error?.code
  if (code === 'NETWORK') return t('error.network')
  if (code && t(`error.${code}`) !== `error.${code}`) return t(`error.${code}`)
  return error?.message || t('error.generic')
}

export function formatBytes(n) {
  if (!Number.isFinite(n)) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function formatDate(value, locale = 'en') {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  try {
    return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
  } catch {
    return date.toLocaleString()
  }
}

export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  const chunk = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)))
  }
  return btoa(binary)
}

export async function fileToBase64(file) {
  return arrayBufferToBase64(await file.arrayBuffer())
}

export function base64ToBytes(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function downloadBase64(data, filename, mime = 'application/octet-stream') {
  const bytes = base64ToBytes(data)
  const blob = new Blob([bytes], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export function issueText(t, issue) {
  const code = issue?.code || 'unknown'
  const key = `issues.${code}`
  let text = t(key, issue || {})
  if (text === key) text = code
  return text
}

export function shortName(name, max = 22) {
  if (typeof name !== 'string') return ''
  return name.length > max ? name.slice(0, max - 1) + '…' : name
}

/** Coerce remote store/share JSON fields before rendering them as React text. */
export function asText(value) {
  return typeof value === 'string' ? value : ''
}

export function asTextList(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []
}

export function asObjectList(value) {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) : []
}

export function safeClassToken(value) {
  return typeof value === 'string' ? value.replace(/[^a-z0-9_-]/gi, '') : ''
}

export function localizedText(item, locale) {
  const code = locale === 'zh' ? 'zh-CN' : 'en'
  const localized = item?.localized && typeof item.localized === 'object' ? (item.localized[code] ?? item.localized[code.split('-')[0]]) : null
  const local = localized && typeof localized === 'object' ? localized : {}
  return {
    name: asText(local.name) || asText(item?.name),
    summary: asText(local.summary) || asText(local.description) || asText(item?.description),
  }
}
