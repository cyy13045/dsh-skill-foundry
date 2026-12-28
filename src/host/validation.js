import path from 'node:path'
import { extraFrontmatter, isPlainObject, parseSkillMarkdown } from './frontmatter.js'

export const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const LIMITS = Object.freeze({
  name: 64,
  description: 1024,
  descriptionCatalog: 500,
  compatibility: 500,
  bodyLines: 500,
  skillBytes: 256 * 1024,
  fileBytes: 10 * 1024 * 1024,
  totalBytes: 25 * 1024 * 1024,
  files: 500,
})

const SCRIPT_EXT = new Set([
  'sh', 'bash', 'zsh', 'fish', 'ps1', 'psm1', 'bat', 'cmd', 'vbs', 'vbe', 'wsf', 'wsh',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'pyw', 'rb', 'pl', 'php', 'lua', 'r', 'go', 'rs',
  'java', 'class', 'jar', 'cs', 'fs', 'vb', 'swift', 'kt', 'kts', 'scala', 'exe', 'com', 'msi',
  'dll', 'so', 'dylib', 'scr', 'hta', 'app', 'appimage', 'deb', 'rpm', 'dmg', 'pkg', 'lnk', 'reg',
])

const BINARY_EXT = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'tif', 'tiff', 'pdf', 'psd', 'ai', 'eps',
  'zip', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'tar', 'wasm', 'bin', 'dat',
  'mp3', 'wav', 'ogg', 'flac', 'm4a', 'mp4', 'mov', 'avi', 'mkv', 'webm',
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'sqlite', 'db', 'db3', 'pyc', 'pyo', 'o', 'a', 'obj', 'lib', 'lockb',
])

export function isBinaryFile(relPath) {
  const ext = path.posix.extname(String(relPath).replaceAll('\\', '/')).slice(1).toLowerCase()
  return BINARY_EXT.has(ext)
}

const SECRET_FILE = /^(?:\.env(?:\..+)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|\.pgpass|\.htpasswd|auth\.json|credentials|credentials\.json|secrets?\.(?:json|ya?ml|txt)|id_(?:rsa|dsa|ecdsa)(?:\.pub)?|id_ed25519(?:\.pub)?)$/i
const SECRET_EXT = /\.(?:pem|key|p12|pfx|p8|ppk|jks|keystore|kdbx)$/i

export function isLikelySecretFile(relPath) {
  const base = path.posix.basename(String(relPath).replaceAll('\\', '/'))
  return SECRET_FILE.test(base) || SECRET_EXT.test(base)
}

export function isScriptFile(relPath) {
  const ext = path.posix.extname(String(relPath).replaceAll('\\', '/')).slice(1).toLowerCase()
  return SCRIPT_EXT.has(ext)
}

export function issue(severity, code, params = {}) {
  return { severity, code, ...params }
}

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
  /\b(?:sk|rk)-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{12,}\b/g,
  /(?<=(?:api[_-]?key|secret|token|password)\s*[:=]\s*["']?)[A-Za-z0-9_\-./+]{20,}/gi,
]

export function hasSecretLikeContent(text) {
  if (typeof text !== 'string' || text.length < 12) return false
  return SECRET_PATTERNS.some((pattern) => {
    pattern.lastIndex = 0
    const found = pattern.test(text)
    pattern.lastIndex = 0
    return found
  })
}

/** Redact common credential shapes before skill text is sent to a model. */
export function redactSecrets(text) {
  let out = String(text ?? '')
  for (const pattern of SECRET_PATTERNS) {
    pattern.lastIndex = 0
    out = out.replace(pattern, (match) => {
      if (match.startsWith('-----BEGIN')) return '[REDACTED PRIVATE KEY]'
      return '[REDACTED]'
    })
    pattern.lastIndex = 0
  }
  return out
}

/** Recursively redact secret-like strings before returning saved content to AI tools. */
export function redactDeep(value) {
  if (typeof value === 'string') return redactSecrets(value)
  if (Array.isArray(value)) return value.map(redactDeep)
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) {
      if (/^(?:password|secret|token|api[_-]?key|authorization)$/i.test(key) && typeof item === 'string') out[key] = '[REDACTED]'
      else out[key] = redactDeep(item)
    }
    return out
  }
  return value
}

function stringLength(value) {
  return Array.from(value).length
}

/**
 * Deterministic checks for a skill package. These catch malformed metadata,
 * unsafe paths, broken references and common secrets; they are not a security
 * certificate for the skill's natural-language instructions.
 */
export function validateSkill({ content, files = [], dirName, rootDir } = {}) {
  const issues = []
  const add = (severity, code, params) => issues.push(issue(severity, code, params))
  const parsed = parseSkillMarkdown(content)
  const data = parsed.data ?? {}

  if (!parsed.ok) {
    add('error', parsed.error, parsed.detail ? { detail: parsed.detail } : {})
  }

  if (parsed.ok) {
    if (typeof data.name !== 'string' || data.name.trim() === '') {
      add('error', 'name_required')
    } else {
      if (data.name.length > LIMITS.name) add('error', 'name_too_long', { limit: LIMITS.name })
      if (!NAME_PATTERN.test(data.name)) add('error', 'name_invalid')
      if (dirName && dirName !== data.name) add('error', 'name_folder_mismatch', { folder: dirName, name: data.name })
    }

    if (typeof data.description !== 'string' || data.description.trim() === '') {
      add('error', 'description_required')
    } else {
      const length = stringLength(data.description)
      if (length > LIMITS.description) add('error', 'description_too_long', { limit: LIMITS.description, length })
      else if (length > LIMITS.descriptionCatalog) add('warning', 'description_catalog_truncated', { limit: LIMITS.descriptionCatalog, length })
    }

    if (data.license !== undefined && typeof data.license !== 'string') add('error', 'license_type')
    if (data.compatibility !== undefined) {
      if (typeof data.compatibility !== 'string') add('error', 'compatibility_type')
      else if (stringLength(data.compatibility) > LIMITS.compatibility) add('error', 'compatibility_too_long', { limit: LIMITS.compatibility })
    }
    if (data['allowed-tools'] !== undefined && typeof data['allowed-tools'] !== 'string' && !Array.isArray(data['allowed-tools'])) {
      add('error', 'allowed_tools_type')
    }
    if (data.metadata !== undefined) {
      if (!isPlainObject(data.metadata)) add('error', 'metadata_type')
      else {
        for (const [key, value] of Object.entries(data.metadata)) {
          if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
            add('warning', 'metadata_value_not_scalar', { key })
          }
        }
      }
    }

    const known = new Set(['name', 'description', 'license', 'compatibility', 'allowed-tools', 'metadata', 'disable-model-invocation', 'user-invocable'])
    for (const key of Object.keys(extraFrontmatter(data))) {
      if (!known.has(key)) add('warning', 'unknown_frontmatter', { key })
    }
    for (const flag of ['disable-model-invocation', 'user-invocable']) {
      if (data[flag] !== undefined && typeof data[flag] !== 'boolean') add('warning', 'flag_not_boolean', { key: flag })
    }
  }

  if (typeof content === 'string') {
    if (Buffer.byteLength(content, 'utf8') > LIMITS.skillBytes) add('error', 'skill_too_large', { limit: LIMITS.skillBytes })
    if (parsed.body.trim() === '') add('error', 'body_empty')
    const bodyLines = parsed.body.split(/\r?\n/).length
    if (bodyLines > LIMITS.bodyLines) add('warning', 'body_long', { lines: bodyLines, limit: LIMITS.bodyLines })
    if (hasSecretLikeContent(content)) add('warning', 'secret_pattern_detected')

    const fileSet = new Set(files.map((f) => (typeof f === 'string' ? f : f.path)))
    const body = parsed.body
    const linkPattern = /!?\[[^\]]*\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+["'][^"']*["'])?\s*\)/g
    let match
    while ((match = linkPattern.exec(body)) !== null) {
      let target = (match[1] || match[2] || '').trim()
      if (!target || /^(?:https?:|mailto:|tel:|data:|#)/i.test(target)) continue
      if (target.includes('{{') || target.includes('${')) continue
      target = target.split('#')[0].split('?')[0]
      try { target = decodeURIComponent(target) } catch {}
      if (target.startsWith('/') || /^[A-Za-z]:/.test(target)) {
        add('warning', 'reference_absolute', { target })
        continue
      }
      const normalized = path.posix.normalize(target.replaceAll('\\', '/'))
      if (normalized === '..' || normalized.startsWith('../')) {
        add('error', 'reference_escapes_root', { target })
        continue
      }
      if (normalized === 'SKILL.md' || normalized === './SKILL.md') continue
      if (fileSet.size > 0 && !fileSet.has(normalized)) add('warning', 'reference_missing', { target, path: normalized })
    }
  }

  if (files.length > LIMITS.files) add('error', 'too_many_files', { count: files.length, limit: LIMITS.files })
  for (const file of files) {
    const rel = typeof file === 'string' ? file : file.path
    const size = typeof file === 'object' && Number.isFinite(file.size) ? file.size : 0
    if (rel === 'SKILL.md') continue
    if (isScriptFile(rel)) add('warning', 'script_attachment', { path: rel })
    if (isLikelySecretFile(rel)) add('warning', 'sensitive_file', { path: rel })
    if (!isScriptFile(rel) && !isLikelySecretFile(rel) && isBinaryFile(rel)) add('warning', 'binary_attachment', { path: rel })
    if (size > LIMITS.fileBytes) add('error', 'file_too_large', { path: rel, limit: LIMITS.fileBytes })
  }
  const totalBytes = files.reduce((sum, file) => sum + (typeof file === 'object' && Number.isFinite(file.size) ? file.size : 0), 0)
  if (totalBytes > LIMITS.totalBytes) add('error', 'package_too_large', { limit: LIMITS.totalBytes })

  // Keep only the first occurrence of a code+path pair for readable reports.
  const seen = new Set()
  const unique = issues.filter((item) => {
    const key = `${item.severity}|${item.code}|${item.path ?? ''}|${item.target ?? ''}|${item.key ?? ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return {
    ok: !unique.some((item) => item.severity === 'error'),
    errors: unique.filter((item) => item.severity === 'error'),
    warnings: unique.filter((item) => item.severity === 'warning'),
    issues: unique,
  }
}

export function hasErrors(report) {
  return report.errors.length > 0
}
