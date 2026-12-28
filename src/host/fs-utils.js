import { createHash, randomUUID } from 'node:crypto'
import { constants as fsConstants, existsSync, promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isLikelySecretFile } from './validation.js'

export function resolveDshHome(env = process.env) {
  const explicit = typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : ''
  return path.resolve(explicit || path.join(os.homedir(), '.dsh'))
}

export function nowIso() {
  return new Date().toISOString()
}

export function newId() {
  return randomUUID()
}

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex')
}

export function sha256Text(text) {
  return sha256(Buffer.from(text, 'utf8'))
}

export function toPosix(value) {
  return String(value).replaceAll('\\', '/')
}

/** Validate and normalize a path relative to a skill directory. */
export function safeRelativePath(raw) {
  if (typeof raw !== 'string') return null
  let value = raw.trim().replaceAll('\\', '/')
  if (!value || value.length > 300 || value.includes('\0')) return null
  if (value.startsWith('/') || /^[A-Za-z]:/.test(value)) return null
  if (value.split('/').some((part) => part === '' || part === '.' || part === '..' || part.includes(':'))) return null
  const normalized = path.posix.normalize(value)
  if (normalized === '.' || normalized.startsWith('../') || normalized.startsWith('/')) return null
  return normalized
}

export function resolveInside(root, rel) {
  const normalized = safeRelativePath(rel)
  if (normalized === null) throw Object.assign(new Error('Unsafe relative path.'), { code: 'UNSAFE_PATH' })
  const base = path.resolve(root)
  const target = path.resolve(base, ...normalized.split('/'))
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw Object.assign(new Error('Path escapes its root.'), { code: 'UNSAFE_PATH' })
  }
  return { path: target, rel: normalized }
}

export async function pathExists(target) {
  try {
    await fs.access(target, fsConstants.F_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Walk each existing component below root and reject symbolic links/junctions.
 * The lexical check in resolveInside is not enough on Windows: a junction
 * inside an allowed directory can otherwise redirect a read or write outside.
 */
export async function assertNoSymlinkPath(root, rel) {
  const { rel: normalized } = resolveInside(root, rel)
  const parts = normalized.split('/')
  let current = path.resolve(root)
  for (let index = 0; index < parts.length; index++) {
    current = path.join(current, parts[index])
    let stat
    try { stat = await fs.lstat(current) } catch (error) {
      if (error?.code === 'ENOENT') break
      throw error
    }
    if (stat.isSymbolicLink()) {
      throw Object.assign(new Error('Symbolic links are not allowed inside a managed skill.'), { code: 'UNSAFE_PATH' })
    }
    if (index < parts.length - 1 && !stat.isDirectory()) {
      throw Object.assign(new Error('A parent path component is not a directory.'), { code: 'UNSAFE_PATH' })
    }
  }
}

export function pathExistsSync(target) {
  return existsSync(target)
}

export async function writeFileAtomic(target, data) {
  const dir = path.dirname(target)
  await fs.mkdir(dir, { recursive: true })
  const temp = path.join(dir, `.${path.basename(target)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`)
  try {
    await fs.writeFile(temp, data)
    await fs.rename(temp, target)
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => {})
    throw error
  }
}

export async function writeJsonAtomic(target, value) {
  await writeFileAtomic(target, JSON.stringify(value, null, 2) + '\n')
}

export async function readJson(target, fallback = undefined) {
  try {
    return JSON.parse(await fs.readFile(target, 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback
    throw error
  }
}

/** Stat a file tree without following symlinks and without reading file data. */
export async function statTree(root, { maxFiles = 2000, maxBytes = 200 * 1024 * 1024 } = {}) {
  const files = []
  const skipped = []
  let totalBytes = 0
  let truncated = false

  async function visit(current, prefix) {
    let stat
    try {
      stat = await fs.lstat(current)
    } catch (error) {
      skipped.push({ path: prefix || '.', reason: error?.code || 'unreadable' })
      return
    }
    if (stat.isSymbolicLink()) {
      skipped.push({ path: prefix || '.', reason: 'symlink' })
      return
    }
    if (stat.isFile()) {
      if (files.length >= maxFiles) { truncated = true; return }
      totalBytes += stat.size
      if (totalBytes > maxBytes) { truncated = true; return }
      files.push({ path: prefix, size: stat.size, mtimeMs: stat.mtimeMs })
      return
    }
    if (!stat.isDirectory()) {
      skipped.push({ path: prefix || '.', reason: 'not_regular' })
      return
    }
    let entries
    try {
      entries = await fs.readdir(current, { withFileTypes: true })
    } catch (error) {
      skipped.push({ path: prefix || '.', reason: error?.code || 'unreadable' })
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules') {
        skipped.push({ path: prefix ? `${prefix}/${entry.name}` : entry.name, reason: 'ignored_dependency_directory' })
        continue
      }
      await visit(path.join(current, entry.name), prefix ? `${prefix}/${entry.name}` : entry.name)
    }
  }
  await visit(root, '')
  files.sort((a, b) => a.path.localeCompare(b.path))
  return { files, skipped, totalBytes, truncated }
}

/** Read a skill directory as a Map<relative path, bytes>, never following symlinks. */
export async function readTree(root, { maxFiles = 2000, maxBytes = 200 * 1024 * 1024 } = {}) {
  const stat = await fs.lstat(root)
  if (stat.isFile()) {
    const data = await fs.readFile(root)
    return new Map([['SKILL.md', new Uint8Array(data)]])
  }
  const tree = await statTree(root, { maxFiles, maxBytes })
  const files = new Map()
  for (const entry of tree.files) {
    if (entry.size > 50 * 1024 * 1024) {
      tree.skipped.push({ path: entry.path, reason: 'file_too_large' })
      continue
    }
    files.set(entry.path, new Uint8Array(await fs.readFile(resolveInside(root, entry.path).path)))
  }
  return { files, skipped: tree.skipped, truncated: tree.truncated }
}

export function normalizeReadTreeResult(result) {
  return result instanceof Map ? { files: result, skipped: [], truncated: false } : result
}

/** Write a Map of files under root, staging in a sibling temp directory. */
export async function writeTree(root, files, { replace = true } = {}) {
  const parent = path.dirname(root)
  await fs.mkdir(parent, { recursive: true })
  const stage = path.join(parent, `.stage-${process.pid}-${randomUUID()}`)
  await fs.mkdir(stage, { recursive: true })
  try {
    const seen = new Map()
    for (const [rel, data] of files) {
      const key = toPosix(rel).normalize('NFC').toLowerCase()
      if (seen.has(key)) {
        throw Object.assign(new Error('Duplicate file paths are not allowed inside a managed skill.'), { code: 'UNSAFE_PATH' })
      }
      seen.set(key, rel)
      const target = resolveInside(stage, rel)
      await fs.mkdir(path.dirname(target.path), { recursive: true })
      await fs.writeFile(target.path, data)
    }
    if (replace && await pathExists(root)) await fs.rm(root, { recursive: true, force: true })
    await fs.rename(stage, root)
  } catch (error) {
    await fs.rm(stage, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

export async function copyTree(source, target) {
  const result = normalizeReadTreeResult(await readTree(source))
  await writeTree(target, result.files, { replace: true })
  return result.files
}

export async function removePath(target) {
  await fs.rm(target, { recursive: true, force: true })
}

export async function movePath(source, target) {
  await fs.mkdir(path.dirname(target), { recursive: true })
  try {
    await fs.rename(source, target)
  } catch (error) {
    if (error?.code !== 'EXDEV') throw error
    await copyTree(source, target)
    await fs.rm(source, { recursive: true, force: true })
  }
}

/** Stable digest over paths and bytes of a file Map. */
export function hashFileMap(files) {
  const hash = createHash('sha256')
  for (const rel of [...files.keys()].sort()) {
    hash.update(rel)
    hash.update('\0')
    hash.update(files.get(rel))
    hash.update('\0')
  }
  return hash.digest('hex')
}

const TEXT_EXTENSIONS = new Set([
  'md', 'markdown', 'mdx', 'txt', 'rst', 'adoc', 'json', 'jsonc', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'psm1', 'bat', 'cmd',
  'rb', 'pl', 'php', 'lua', 'r', 'go', 'rs', 'java', 'cs', 'c', 'h', 'cpp', 'hpp', 'swift', 'kt', 'kts', 'sql',
  'html', 'htm', 'css', 'scss', 'less', 'xml', 'svg', 'csv', 'tsv', 'log', 'env', 'graphql', 'gql', 'dockerfile',
])

export function isTextPath(rel) {
  const base = path.posix.basename(toPosix(rel)).toLowerCase()
  if (base === 'dockerfile' || base === 'makefile' || base === 'readme') return true
  const ext = path.posix.extname(base).slice(1)
  return TEXT_EXTENSIONS.has(ext)
}

export function isBinaryPath(rel) {
  return !isTextPath(rel)
}

export function looksBinary(bytes) {
  const sample = bytes.subarray(0, Math.min(bytes.length, 8000))
  for (const byte of sample) if (byte === 0) return true
  return false
}

export function describeFiles(entries) {
  return entries.map((entry) => ({
    path: entry.path,
    size: entry.size,
    kind: isTextPath(entry.path) ? 'text' : 'binary',
    sensitive: isLikelySecretFile(entry.path),
  }))
}

export function defaultFileMode() {
  return 0o600
}
