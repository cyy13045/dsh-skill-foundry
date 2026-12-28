import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

export const ARCHIVE_LIMITS = Object.freeze({
  inputBytes: 40 * 1024 * 1024,
  totalBytes: 120 * 1024 * 1024,
  fileBytes: 20 * 1024 * 1024,
  entries: 5000,
})

export class ArchiveError extends Error {
  constructor(code, message, details) {
    super(message)
    this.name = 'ArchiveError'
    this.code = code
    this.details = details
  }
}

/** Key used to detect archive paths that collide on case-insensitive filesystems. */
function archiveNameKey(name) {
  return String(name).normalize('NFC').toLowerCase()
}

/** Return a safe POSIX relative archive path, or null when it must be rejected. */
export function safeZipName(raw) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 400) return null
  if (raw.includes('\0') || raw.includes('\\')) return null
  if (raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) return null
  const parts = raw.split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..' || part.includes(':'))) return null
  if (raw.endsWith('/')) return null
  return parts.join('/')
}

/**
 * Safely unpack a ZIP into a Map. Nothing is written to disk here. The filter
 * enforces name and size budgets before fflate expands each entry.
 */
export function unpackZip(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (bytes.byteLength === 0) throw new ArchiveError('ARCHIVE_EMPTY', 'The archive is empty.')
  if (bytes.byteLength > ARCHIVE_LIMITS.inputBytes) {
    throw new ArchiveError('ARCHIVE_TOO_LARGE', 'The archive exceeds the upload limit.', { limit: ARCHIVE_LIMITS.inputBytes })
  }
  const problems = []
  let originalTotal = 0
  let accepted = 0
  const seenNames = new Map()
  let unzipped
  try {
    unzipped = unzipSync(bytes, {
      filter(file) {
        if (file.name.endsWith('/')) return false
        const name = safeZipName(file.name)
        if (name === null) {
          problems.push({ code: 'ARCHIVE_UNSAFE_PATH', path: file.name })
          return false
        }
        const nameKey = archiveNameKey(name)
        if (seenNames.has(nameKey)) {
          problems.push({ code: 'ARCHIVE_DUPLICATE_PATH', path: name, duplicateOf: seenNames.get(nameKey) })
          return false
        }
        seenNames.set(nameKey, name)
        if (file.originalSize > ARCHIVE_LIMITS.fileBytes) {
          problems.push({ code: 'ARCHIVE_FILE_TOO_LARGE', path: name, size: file.originalSize })
          return false
        }
        originalTotal += file.originalSize
        accepted += 1
        if (originalTotal > ARCHIVE_LIMITS.totalBytes) {
          problems.push({ code: 'ARCHIVE_EXPANSION_TOO_LARGE', limit: ARCHIVE_LIMITS.totalBytes })
          return false
        }
        if (accepted > ARCHIVE_LIMITS.entries) {
          problems.push({ code: 'ARCHIVE_TOO_MANY_FILES', limit: ARCHIVE_LIMITS.entries })
          return false
        }
        return true
      },
    })
  } catch (error) {
    throw new ArchiveError('ARCHIVE_INVALID', 'The file is not a readable ZIP archive.', { cause: String(error?.message ?? error) })
  }
  if (problems.length > 0) {
    throw new ArchiveError('ARCHIVE_REJECTED', 'The archive contains unsafe paths or exceeds size limits.', { problems })
  }
  const files = new Map()
  for (const [name, data] of Object.entries(unzipped)) {
    if (data.length === 0 && name.endsWith('/')) continue
    files.set(name, data)
  }
  return files
}

/** Pack a Map<string, Uint8Array> into a ZIP. */
export function packZip(files) {
  const input = {}
  const seenNames = new Set()
  for (const [name, data] of files) {
    const nameKey = archiveNameKey(name)
    if (seenNames.has(nameKey)) {
      throw new ArchiveError('ARCHIVE_DUPLICATE_PATH', 'The archive contains paths that collide on case-insensitive filesystems.', { path: name })
    }
    seenNames.add(nameKey)
    input[name] = data instanceof Uint8Array ? data : new Uint8Array(data)
  }
  return zipSync(input, { level: 6 })
}

export function bytesToBase64(bytes) {
  return Buffer.from(bytes).toString('base64')
}

export function base64ToBytes(text, maxBytes = ARCHIVE_LIMITS.inputBytes) {
  if (typeof text !== 'string' || text.length === 0) throw new ArchiveError('BASE64_REQUIRED', 'Expected base64 data.')
  if (text.length > Math.ceil(maxBytes * 4 / 3) + 16) throw new ArchiveError('ARCHIVE_TOO_LARGE', 'The upload exceeds the limit.')
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(text)) throw new ArchiveError('BASE64_INVALID', 'The upload is not valid base64.')
  const bytes = Buffer.from(text, 'base64')
  if (bytes.byteLength > maxBytes) throw new ArchiveError('ARCHIVE_TOO_LARGE', 'The upload exceeds the limit.')
  return new Uint8Array(bytes)
}

export function textEntry(map, name) {
  const bytes = map.get(name)
  return bytes ? strFromU8(bytes) : undefined
}

export { strFromU8, strToU8 }
