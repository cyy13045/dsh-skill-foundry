import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { base64ToBytes, bytesToBase64, packZip, textEntry, unpackZip } from './archive.js'
import { validateChineseDescription } from './ai.js'
import { AppError } from './errors.js'
import {
  assertNoSymlinkPath,
  copyTree,
  describeFiles,
  hashFileMap,
  movePath,
  normalizeReadTreeResult,
  nowIso,
  pathExists,
  readJson,
  readTree,
  removePath,
  resolveDshHome,
  resolveInside,
  safeRelativePath,
  sha256Text,
  statTree,
  writeFileAtomic,
  writeJsonAtomic,
  writeTree,
} from './fs-utils.js'
import {
  composeSkillMarkdown,
  extraFrontmatter,
  isPlainObject,
  parseSkillMarkdown,
  pickFields,
  replaceDescriptionMarkdown,
  renameSkillMarkdown,
} from './frontmatter.js'
import { NAME_PATTERN, LIMITS, isLikelySecretFile, isScriptFile, validateSkill } from './validation.js'

const MAX_VERSIONS = 50
const BACKUP_FORMAT = 'dsh-skill-foundry-backup'
const BACKUP_VERSION = 1

function emptyState() {
  return { version: 1, published: {}, drafts: {}, readonlyMeta: {}, settings: { model: null, storeUrl: null, trustedStores: [], autoAiReview: false } }
}

function normalizedTrustedStores(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((url) => typeof url === 'string' && url.trim()).map((url) => url.trim()))].slice(0, 100)
}

function settingsProjection(settings = {}) {
  return {
    model: settings.model ?? null,
    storeUrl: settings.storeUrl ?? null,
    trustedStores: normalizedTrustedStores(settings.trustedStores),
    autoAiReview: settings.autoAiReview === true,
  }
}

function normalizeTags(tags) {
  if (!Array.isArray(tags)) return []
  return [...new Set(tags.filter((tag) => typeof tag === 'string').map((tag) => tag.trim().toLowerCase()).filter(Boolean))].slice(0, 20).map((tag) => tag.slice(0, 32))
}

function safeOrigin(value, fallback = 'human') {
  return ['human', 'ai', 'import', 'copy', 'external'].includes(value) ? value : fallback
}

function validateName(name) {
  if (typeof name !== 'string' || name.length === 0) throw new AppError('NAME_REQUIRED', 'A skill name is required.', { status: 422 })
  if (name.length > LIMITS.name || !NAME_PATTERN.test(name)) {
    throw new AppError('NAME_INVALID', 'Use lowercase letters, digits and single hyphens; the name must be kebab-case.', { status: 422, details: { name } })
  }
}

export class FoundryLibrary {
  constructor({ dshHome = resolveDshHome(), dataRoot, readonly = null, now = () => new Date(), idGenerator = () => randomUUID() } = {}) {
    this.dshHome = path.resolve(dshHome)
    this.skillsRoot = path.join(this.dshHome, 'skills')
    this.dataRoot = path.resolve(dataRoot ?? path.join(this.dshHome, 'skill-foundry'))
    this.draftsRoot = path.join(this.dataRoot, 'drafts')
    this.disabledRoot = path.join(this.dataRoot, 'disabled')
    this.trashRoot = path.join(this.dataRoot, 'trash')
    this.versionsRoot = path.join(this.dataRoot, 'versions')
    this.backupsRoot = path.join(this.dataRoot, 'backups')
    this.statePath = path.join(this.dataRoot, 'state.json')
    this.readonly = readonly
    this.now = now
    this.idGenerator = idGenerator
    this.state = null
    this.queue = Promise.resolve()
    this.pendingRestores = new Map()
  }

  timestamp() {
    return this.now().toISOString()
  }

  async _run(fn) {
    const run = this.queue.then(async () => {
      await this._init()
      return fn()
    })
    this.queue = run.catch(() => {})
    return run
  }

  async _init() {
    if (this.state) return
    for (const dir of [this.skillsRoot, this.dataRoot, this.draftsRoot, this.disabledRoot, this.trashRoot, this.versionsRoot, this.backupsRoot]) {
      await fs.mkdir(dir, { recursive: true })
    }
    try {
      const loaded = await readJson(this.statePath)
      if (loaded === undefined) {
        this.state = emptyState()
      } else if (loaded?.version !== 1 || typeof loaded !== 'object') {
        throw new Error('Unsupported state version.')
      } else {
        this.state = {
          ...emptyState(),
          ...loaded,
          published: loaded.published && typeof loaded.published === 'object' ? loaded.published : {},
          drafts: loaded.drafts && typeof loaded.drafts === 'object' ? loaded.drafts : {},
          readonlyMeta: loaded.readonlyMeta && typeof loaded.readonlyMeta === 'object' ? loaded.readonlyMeta : {},
          settings: settingsProjection(loaded.settings),
        }
      }
    } catch (error) {
      if (error?.code === 'ENOENT') this.state = emptyState()
      else throw new AppError('STATE_UNREADABLE', 'Skill Foundry could not read its state file. It was not overwritten.', { status: 500, details: { cause: String(error?.message ?? error) } })
    }
  }

  async _persist() {
    await writeJsonAtomic(this.statePath, this.state)
  }

  _isSafeUid(uid) {
    return typeof uid === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/.test(uid)
  }

  _publishedPath(uid, rec) {
    if (rec.state === 'active') return path.join(this.skillsRoot, rec.entry)
    if (rec.state === 'disabled') return path.join(this.disabledRoot, uid)
    if (rec.state === 'trash') return path.join(this.trashRoot, uid)
    throw new AppError('STATE_INVALID', 'Unknown published skill state.', { status: 500 })
  }

  _draftPath(uid, rec) {
    return rec.trashed ? path.join(this.trashRoot, uid) : path.join(this.draftsRoot, uid)
  }

  async _rawFromLocation({ uid, rec, state, location, isDirectory }) {
    let stat
    try {
      stat = await fs.lstat(location)
    } catch (error) {
      if (error?.code === 'ENOENT') throw new AppError('SKILL_NOT_FOUND', 'This skill no longer exists on disk.', { status: 404, details: { id: uid } })
      throw error
    }
    if (stat.isSymbolicLink()) {
      throw new AppError('UNSAFE_PATH', 'Symbolic links are not allowed inside a managed skill.', { status: 400 })
    }
    const directory = isDirectory ?? stat.isDirectory()
    let entries = []
    let skipped = []
    let totalBytes = 0
    let truncated = false
    let content = ''
    if (directory) {
      const tree = await statTree(location)
      entries = tree.files
      skipped = tree.skipped
      totalBytes = tree.totalBytes
      truncated = tree.truncated
      const skillFile = entries.find((entry) => entry.path === 'SKILL.md')
      if (skillFile) content = await fs.readFile(path.join(location, 'SKILL.md'), 'utf8')
    } else {
      try {
        content = await fs.readFile(location, 'utf8')
        totalBytes = Buffer.byteLength(content, 'utf8')
        entries = [{ path: 'SKILL.md', size: totalBytes, mtimeMs: stat.mtimeMs }]
      } catch {
        content = ''
      }
    }
    const parsed = parseSkillMarkdown(content)
    const dirName = state === 'active' && directory ? path.basename(location) : (parsed.ok && typeof parsed.data.name === 'string' ? parsed.data.name : rec?.name)
    return { uid, rec, state, location, isDirectory: directory, entries, skipped, totalBytes, truncated, content, parsed, dirName }
  }

  _validation(raw) {
    const report = validateSkill({
      content: raw.content,
      files: raw.entries,
      dirName: raw.dirName,
    })
    if (raw.skipped?.length) {
      const unsafe = raw.skipped.filter((item) => item.reason === 'symlink')
      if (unsafe.length) report.errors.push(...unsafe.map((item) => ({ severity: 'error', code: 'symlink_not_allowed', path: item.path })))
    }
    if (raw.truncated) report.errors.push({ severity: 'error', code: 'package_scan_truncated' })
    report.ok = !report.errors.some((item) => item.severity === 'error')
    report.issues = [...report.errors, ...report.warnings]
    return report
  }

  _summary(raw) {
    const validation = this._validation(raw)
    const parsed = raw.parsed
    const data = parsed.data ?? {}
    const rec = raw.rec ?? {}
    const name = parsed.ok && typeof data.name === 'string' && data.name ? data.name : (rec.name || raw.uid)
    const description = parsed.ok && typeof data.description === 'string' ? data.description : ''
    const meta = raw.state === 'readonly' ? (this.state?.readonlyMeta?.[raw.uid] ?? {}) : rec
    return {
      id: raw.uid,
      state: raw.state,
      readOnly: raw.state === 'readonly',
      origin: rec.origin ?? (raw.state === 'readonly' ? 'readonly' : 'external'),
      name,
      description,
      license: typeof data.license === 'string' ? data.license : '',
      compatibility: typeof data.compatibility === 'string' ? data.compatibility : '',
      tags: normalizeTags(meta.tags),
      favorite: Boolean(meta.favorite),
      createdAt: rec.createdAt ?? null,
      updatedAt: rec.updatedAt ?? null,
      contentHash: raw.content ? sha256Text(raw.content) : '',
      fileCount: raw.entries?.length ?? 0,
      size: raw.totalBytes ?? 0,
      validation: {
        ok: validation.ok,
        errorCount: validation.errors.length,
        warningCount: validation.warnings.length,
        errors: validation.errors,
        warnings: validation.warnings,
      },
      hasScript: validation.issues.some((item) => item.code === 'script_attachment'),
      location: raw.locationLabel ?? raw.location ?? '',
      ...(raw.state === 'trash' ? { priorState: rec.trashed ? 'draft' : (rec.beforeTrash ?? 'active') } : {}),
      ...(rec.source && typeof rec.source === 'object' ? { source: rec.source } : {}),
      ...(raw.state === 'readonly' ? { provider: rec.provider ?? '', dshSource: rec.source ?? '', invocation: rec.invocation ?? null } : {}),
    }
  }

  _detail(raw) {
    const summary = this._summary(raw)
    const validation = this._validation(raw)
    const data = raw.parsed.data ?? {}
    return {
      ...summary,
      content: raw.content,
      body: raw.parsed.body,
      fields: pickFields(data),
      extra: extraFrontmatter(data),
      validation,
      files: describeFiles(raw.entries ?? []),
    }
  }

  _activeLabel(entry) {
    return `skills/${entry}`
  }

  async _scanActive() {
    let changed = false
    let dirents
    try {
      dirents = await fs.readdir(this.skillsRoot, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT') return []
      throw error
    }
    dirents.sort((a, b) => a.name.localeCompare(b.name))
    const activeEntries = Object.entries(this.state.published).filter(([, rec]) => rec.state === 'active')
    const byEntry = new Map(activeEntries.map(([uid, rec]) => [rec.entry, uid]))
    const namesOnDisk = new Set(dirents.map((entry) => entry.name))
    const orphans = activeEntries.filter(([, rec]) => !namesOnDisk.has(rec.entry))
    const seen = new Set()
    const raws = []
    for (const dirent of dirents) {
      if (dirent.name === '.system' || dirent.name.startsWith('.')) continue
      const fullPath = path.join(this.skillsRoot, dirent.name)
      let stat
      try { stat = await fs.lstat(fullPath) } catch { continue }
      if (stat.isSymbolicLink()) continue
      let isDirectory = stat.isDirectory()
      if (isDirectory) {
        try { if (!(await fs.lstat(path.join(fullPath, 'SKILL.md'))).isFile()) continue } catch { continue }
      } else if (stat.isFile() && dirent.name.toLowerCase().endsWith('.md')) {
        isDirectory = false
      } else {
        continue
      }
      let content = ''
      let parsed = { ok: false, data: {}, body: '', error: 'missing_frontmatter' }
      try {
        content = await fs.readFile(isDirectory ? path.join(fullPath, 'SKILL.md') : fullPath, 'utf8')
        parsed = parseSkillMarkdown(content)
      } catch {
        continue
      }
      const parsedName = parsed.ok && typeof parsed.data.name === 'string' ? parsed.data.name : ''
      let uid = byEntry.get(dirent.name)
      if (!uid || seen.has(uid)) {
        const orphan = orphans.find(([candidateUid, rec]) => !seen.has(candidateUid) && (rec.name === parsedName || rec.entry === dirent.name))
        if (orphan) {
          uid = orphan[0]
          this.state.published[uid].entry = dirent.name
          changed = true
        }
      }
      if (!uid) {
        uid = this.idGenerator()
        const timestamp = this.timestamp()
        this.state.published[uid] = {
          name: parsedName || dirent.name.replace(/\.md$/i, ''),
          entry: dirent.name,
          state: 'active',
          tags: [],
          favorite: false,
          createdAt: timestamp,
          updatedAt: timestamp,
          origin: 'external',
        }
        changed = true
      }
      const rec = this.state.published[uid]
      if (parsedName && rec.name !== parsedName) {
        rec.name = parsedName
        changed = true
      }
      if (rec.entry !== dirent.name) {
        rec.entry = dirent.name
        changed = true
      }
      seen.add(uid)
      const raw = await this._rawFromLocation({ uid, rec, state: 'active', location: fullPath, isDirectory })
      raw.locationLabel = this._activeLabel(dirent.name)
      raws.push(raw)
    }
    if (changed) await this._persist()
    return raws
  }

  async _scanDrafts({ includeTrash = false } = {}) {
    const raws = []
    for (const [uid, rec] of Object.entries(this.state.drafts)) {
      if (!this._isSafeUid(uid)) continue
      if (Boolean(rec.trashed) && !includeTrash) continue
      const location = this._draftPath(uid, rec)
      if (!(await pathExists(location))) continue
      let raw
      try {
        raw = await this._rawFromLocation({ uid, rec, state: rec.trashed ? 'trash' : 'draft', location })
      } catch (error) {
        if (error?.code === 'UNSAFE_PATH') continue
        throw error
      }
      raw.locationLabel = rec.trashed ? `trash/${uid}` : `drafts/${uid}`
      raws.push(raw)
    }
    return raws
  }

  async _scanPublishedByState(states) {
    const raws = []
    for (const [uid, rec] of Object.entries(this.state.published)) {
      if (!this._isSafeUid(uid) || !states.includes(rec.state)) continue
      const location = this._publishedPath(uid, rec)
      if (!(await pathExists(location))) continue
      let raw
      try {
        raw = await this._rawFromLocation({ uid, rec, state: rec.state, location })
      } catch (error) {
        if (error?.code === 'UNSAFE_PATH') continue
        throw error
      }
      raw.locationLabel = rec.state === 'active' ? this._activeLabel(rec.entry) : `${rec.state}/${uid}`
      raws.push(raw)
    }
    return raws
  }

  async list() {
    return this._run(async () => {
      const active = await this._scanActive()
      const disabled = await this._scanPublishedByState(['disabled'])
      const drafts = await this._scanDrafts()
      const publishedTrash = await this._scanPublishedByState(['trash'])
      const draftTrash = await this._scanDrafts({ includeTrash: true })
      const trash = [...publishedTrash, ...draftTrash.filter((raw) => raw.state === 'trash')]
      let readonly = []
      if (this.readonly?.list) {
        try { readonly = await this.readonly.list() } catch { readonly = [] }
      }
      const skills = [
        ...active.map((raw) => this._summary(raw)),
        ...drafts.map((raw) => this._summary(raw)),
        ...disabled.map((raw) => this._summary(raw)),
        ...readonly.map((raw) => this._summary(raw)),
      ]
      const stateOrder = { active: 0, draft: 1, disabled: 2, readonly: 3 }
      skills.sort((a, b) => (stateOrder[a.state] ?? 9) - (stateOrder[b.state] ?? 9) || a.name.localeCompare(b.name))
      const all = [...skills, ...trash.map((raw) => this._summary(raw))]
      return {
        skills,
        trash: trash.map((raw) => this._summary(raw)),
        counts: {
          total: skills.length,
          active: skills.filter((s) => s.state === 'active').length,
          disabled: skills.filter((s) => s.state === 'disabled').length,
          drafts: skills.filter((s) => s.state === 'draft').length,
          readonly: skills.filter((s) => s.state === 'readonly').length,
          trash: trash.length,
          needsAttention: skills.filter((s) => s.validation.errorCount > 0 || s.validation.warningCount > 0).length,
        },
        tags: [...new Set(all.flatMap((s) => s.tags))].sort(),
      }
    })
  }

  async getSettings() {
    return this._run(async () => settingsProjection(this.state.settings))
  }

  async setStoreUrl(storeUrl) {
    return this._run(async () => {
      if (storeUrl !== null && storeUrl !== undefined && typeof storeUrl !== 'string') {
        throw new AppError('STORE_URL_INVALID', 'The store address is invalid.', { status: 422 })
      }
      this.state.settings.storeUrl = storeUrl ? storeUrl : null
      await this._persist()
      return settingsProjection(this.state.settings)
    })
  }

  async setStorePolicy({ storeUrl, trusted, autoAiReview } = {}) {
    return this._run(async () => {
      if (trusted !== undefined && typeof trusted !== 'boolean') {
        throw new AppError('STORE_POLICY_INVALID', 'Store trust must be a boolean.', { status: 422 })
      }
      if (autoAiReview !== undefined && typeof autoAiReview !== 'boolean') {
        throw new AppError('STORE_POLICY_INVALID', 'Automatic AI review must be a boolean.', { status: 422 })
      }
      if (trusted !== undefined) {
        if (typeof storeUrl !== 'string' || !storeUrl.trim()) {
          throw new AppError('STORE_POLICY_INVALID', 'A store address is required to change trust.', { status: 422 })
        }
        const url = storeUrl.trim()
        const list = normalizedTrustedStores(this.state.settings.trustedStores).filter((item) => item !== url)
        this.state.settings.trustedStores = trusted ? [url, ...list].slice(0, 100) : list
      }
      if (autoAiReview !== undefined) this.state.settings.autoAiReview = autoAiReview
      await this._persist()
      return settingsProjection(this.state.settings)
    })
  }

  async setModel(model) {
    return this._run(async () => {
      if (model !== null && model !== undefined) {
        if (typeof model !== 'object' || typeof model.provider !== 'string' || typeof model.model !== 'string') {
          throw new AppError('MODEL_INVALID', 'Invalid model selection.', { status: 422 })
        }
        this.state.settings.model = { provider: model.provider, model: model.model }
      } else {
        this.state.settings.model = null
      }
      await this._persist()
      return settingsProjection(this.state.settings)
    })
  }

  async _findRaw(uid) {
    if (!this._isSafeUid(uid) || uid.startsWith('readonly:')) {
      if (this.readonly?.get && typeof uid === 'string' && uid.startsWith('readonly:')) return this.readonly.get(uid)
      throw new AppError('SKILL_NOT_FOUND', 'Skill not found.', { status: 404 })
    }
    const active = (await this._scanActive()).find((raw) => raw.uid === uid)
    if (active) return active
    const pubRec = this.state.published[uid]
    if (pubRec && ['disabled', 'trash'].includes(pubRec.state)) {
      const location = this._publishedPath(uid, pubRec)
      if (await pathExists(location)) {
        const raw = await this._rawFromLocation({ uid, rec: pubRec, state: pubRec.state, location })
        raw.locationLabel = `${pubRec.state}/${uid}`
        return raw
      }
    }
    const draftRec = this.state.drafts[uid]
    if (draftRec) {
      const location = this._draftPath(uid, draftRec)
      if (await pathExists(location)) {
        const raw = await this._rawFromLocation({ uid, rec: draftRec, state: draftRec.trashed ? 'trash' : 'draft', location })
        raw.locationLabel = draftRec.trashed ? `trash/${uid}` : `drafts/${uid}`
        return raw
      }
    }
    throw new AppError('SKILL_NOT_FOUND', 'Skill not found.', { status: 404, details: { id: uid } })
  }

  async _getUnlocked(uid) {
    if (typeof uid === 'string' && uid.startsWith('readonly:')) {
      if (!this.readonly?.get) throw new AppError('SKILL_NOT_FOUND', 'Read-only skill not found.', { status: 404 })
      const raw = await this.readonly.get(uid)
      if (!raw) throw new AppError('SKILL_NOT_FOUND', 'Read-only skill not found.', { status: 404 })
      return this._detail(raw)
    }
    const raw = await this._findRaw(uid)
    return this._detail(raw)
  }

  async get(uid) {
    return this._run(() => this._getUnlocked(uid))
  }

  /** Full package digest (every managed file), used to bind human confirmations. */
  async getPackageHash(uid) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      if (raw.state === 'readonly') return hashFileMap(new Map([['SKILL.md', Buffer.from(raw.content, 'utf8')]]))
      const tree = normalizeReadTreeResult(await readTree(raw.location))
      return hashFileMap(tree.files)
    })
  }

  async readFile(uid, rel) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      const normalized = safeRelativePath(rel)
      if (normalized === null) throw new AppError('UNSAFE_PATH', 'Invalid file path.', { status: 400 })
      if (raw.state === 'readonly') {
        const data = await this.readonly?.readFile?.(uid, normalized)
        if (!data) throw new AppError('FILE_NOT_FOUND', 'File not found.', { status: 404 })
        return this._serializeFile(normalized, data)
      }
      if (!raw.isDirectory && normalized !== 'SKILL.md') throw new AppError('FILE_NOT_FOUND', 'Flat-file skills only contain SKILL.md.', { status: 404 })
      if (raw.isDirectory && !raw.entries.some((entry) => entry.path === normalized)) {
        throw new AppError('FILE_NOT_FOUND', 'File not found.', { status: 404 })
      }
      const target = raw.isDirectory ? resolveInside(raw.location, normalized).path : raw.location
      if (raw.isDirectory) await assertNoSymlinkPath(raw.location, normalized)
      const stat = await fs.lstat(target)
      if (!stat.isFile() || stat.isSymbolicLink()) throw new AppError('FILE_NOT_FOUND', 'File not found.', { status: 404 })
      if (stat.size > 4 * 1024 * 1024) throw new AppError('FILE_TOO_LARGE', 'This file is too large to preview in the browser.', { status: 413 })
      return this._serializeFile(normalized, await fs.readFile(target))
    })
  }

  _serializeFile(rel, bytes) {
    const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
    const { isTextPath, looksBinary } = this._fsHelpers ?? {}
    const text = this._looksText(rel, data)
    return {
      path: rel,
      size: data.length,
      kind: text ? 'text' : 'binary',
      ...(text ? { text: data.toString('utf8') } : (data.length <= 2 * 1024 * 1024 ? { dataBase64: data.toString('base64') } : {})),
    }
  }

  _looksText(rel, data) {
    const base = path.posix.basename(rel).toLowerCase()
    const ext = path.posix.extname(base).slice(1)
    const textExt = new Set(['md', 'markdown', 'mdx', 'txt', 'rst', 'json', 'jsonc', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd', 'rb', 'pl', 'php', 'lua', 'r', 'go', 'rs', 'java', 'cs', 'c', 'h', 'cpp', 'hpp', 'swift', 'kt', 'sql', 'html', 'htm', 'css', 'scss', 'less', 'xml', 'svg', 'csv', 'tsv', 'log', 'env', 'graphql', 'dockerfile'])
    if (!textExt.has(ext) && base !== 'dockerfile' && base !== 'makefile') return false
    const sample = data.subarray(0, Math.min(data.length, 8000))
    for (const byte of sample) if (byte === 0) return false
    return true
  }

  _assertEditable(raw) {
    if (raw.state === 'readonly') throw new AppError('READ_ONLY', 'This skill comes from another source and is read-only here.', { status: 403 })
  }

  _mergedDraftInput(raw, input) {
    if (typeof input.content === 'string') {
      const parsed = parseSkillMarkdown(input.content)
      if (parsed.ok) {
        const fields = pickFields(parsed.data ?? {})
        const extra = extraFrontmatter(parsed.data ?? {})
        return { fields, body: parsed.body, extra, content: composeSkillMarkdown(fields, parsed.body, extra) }
      }
    }
    const existing = pickFields(raw.parsed.data ?? {})
    const fields = { ...existing, ...(input.fields ?? {}) }
    const body = input.body !== undefined ? input.body : raw.parsed.body
    const extra = extraFrontmatter(raw.parsed.data ?? {})
    return { fields, body, extra, content: composeSkillMarkdown(fields, body, extra) }
  }

  async createDraft(input = {}, { origin = 'human' } = {}) {
    return this._run(async () => {
      const fields = { ...(input.fields ?? {}) }
      if (!fields.name) fields.name = 'untitled-skill'
      const content = input.content ?? composeSkillMarkdown(fields, input.body ?? '', input.extra ?? {})
      const parsed = parseSkillMarkdown(content)
      const uid = this.idGenerator()
      const timestamp = this.timestamp()
      await writeTree(path.join(this.draftsRoot, uid), new Map([['SKILL.md', Buffer.from(content, 'utf8')]]))
      this.state.drafts[uid] = {
        name: parsed.ok && typeof parsed.data.name === 'string' ? parsed.data.name : fields.name,
        origin: safeOrigin(origin),
        createdAt: timestamp,
        updatedAt: timestamp,
        tags: normalizeTags(input.tags),
        favorite: Boolean(input.favorite),
        trashed: false,
      }
      await this._persist()
      return this._getUnlocked(uid)
    })
  }

  async saveDraft(uid, input = {}) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      if (raw.state !== 'draft') throw new AppError('NOT_DRAFT', 'Only drafts can be edited here.', { status: 409 })
      if (input.expectedHash && input.expectedHash !== sha256Text(raw.content)) {
        throw new AppError('STALE_CONTENT', 'The draft changed since it was opened. Reload it before saving.', { status: 409 })
      }
      const merged = this._mergedDraftInput(raw, input)
      await writeFileAtomic(path.join(raw.location, 'SKILL.md'), merged.content)
      const parsed = parseSkillMarkdown(merged.content)
      raw.rec.updatedAt = this.timestamp()
      if (parsed.ok && typeof parsed.data.name === 'string' && parsed.data.name) raw.rec.name = parsed.data.name
      await this._persist()
      return this._getUnlocked(uid)
    })
  }

  /**
   * Replace the full description as a single surgical edit. Used by the
   * Chinese-description flow after the human explicitly accepts a candidate.
   */
  async updateDescription(uid, { description, expectedHash, acknowledgeWarnings = false } = {}) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      if (!['active', 'draft'].includes(raw.state)) {
        throw new AppError('DESCRIPTION_NOT_EDITABLE', 'Only an enabled skill or a draft can receive a new description.', { status: 409 })
      }
      const checked = validateChineseDescription(description)
      if (!checked.ok) throw new AppError('DESCRIPTION_INVALID', 'The Chinese description must be one natural, complete Chinese sentence of at most 500 characters.', { status: 422, details: checked })
      if (expectedHash && expectedHash !== sha256Text(raw.content)) {
        throw new AppError('STALE_CONTENT', 'The skill changed since it was opened. Reload it before saving.', { status: 409 })
      }
      let next
      try { next = replaceDescriptionMarkdown(raw.content, checked.value) } catch (error) {
        throw new AppError('DESCRIPTION_INVALID', String(error?.message ?? error), { status: 422 })
      }
      const parsed = parseSkillMarkdown(next)
      const name = parsed.ok && typeof parsed.data.name === 'string' ? parsed.data.name : raw.rec.name
      const report = validateSkill({
        content: next,
        files: raw.entries.map((entry) => ({ ...entry, path: entry.path })),
        dirName: raw.isDirectory ? name : undefined,
      })
      await this._validateOrThrow(report, { acknowledgeWarnings })
      if (next === raw.content) return this._getUnlocked(uid)
      await this._snapshot(uid, 'before-description')
      if (raw.isDirectory) await writeFileAtomic(path.join(raw.location, 'SKILL.md'), next)
      else await writeFileAtomic(raw.location, next)
      raw.rec.updatedAt = this.timestamp()
      if (name) raw.rec.name = name
      await this._persist()
      await this._snapshot(uid, 'description-zh')
      return this._getUnlocked(uid)
    })
  }

  async _conflictByName(name, exceptUid = null) {
    const active = await this._scanActive()
    for (const raw of active) {
      if (raw.uid !== exceptUid && (raw.rec.name === name || raw.rec.entry === name || raw.rec.entry === `${name}.md`)) return raw.uid
    }
    for (const [uid, rec] of Object.entries(this.state.published)) {
      if (uid === exceptUid || rec.state === 'trash') continue
      if (rec.name === name) return uid
    }
    return null
  }

  async findConflictByName(name, exceptUid = null) {
    return this._run(() => this._conflictByName(name, exceptUid))
  }

  async _validateOrThrow(report, { acknowledgeWarnings = false } = {}) {
    if (report.errors.length > 0) {
      throw new AppError('VALIDATION_FAILED', 'Fix the blocking validation errors before continuing.', { status: 422, details: { issues: report.errors } })
    }
    if (report.warnings.length > 0 && !acknowledgeWarnings) {
      throw new AppError('WARNINGS_NEED_ACK', 'This change has warnings. Confirm that you want to continue.', { status: 409, details: { issues: report.warnings } })
    }
  }

  async createSkill(input = {}) {
    return this._run(async () => {
      const fields = { ...(input.fields ?? {}) }
      validateName(fields.name)
      const content = input.content ?? composeSkillMarkdown(fields, input.body ?? '', input.extra ?? {})
      const entries = [{ path: 'SKILL.md', size: Buffer.byteLength(content, 'utf8') }]
      const report = validateSkill({ content, files: entries, dirName: fields.name })
      await this._validateOrThrow(report, { acknowledgeWarnings: input.acknowledgeWarnings })
      if (await this._conflictByName(fields.name)) {
        throw new AppError('NAME_CONFLICT', 'A skill with this name already exists.', { status: 409, details: { name: fields.name } })
      }
      const target = path.join(this.skillsRoot, fields.name)
      if (await pathExists(target) || await pathExists(path.join(this.skillsRoot, `${fields.name}.md`))) {
        throw new AppError('NAME_CONFLICT', 'A skill with this name already exists on disk.', { status: 409, details: { name: fields.name } })
      }
      const uid = this.idGenerator()
      const timestamp = this.timestamp()
      await writeTree(target, new Map([['SKILL.md', Buffer.from(content, 'utf8')]]))
      this.state.published[uid] = {
        name: fields.name,
        entry: fields.name,
        state: 'active',
        tags: normalizeTags(input.tags),
        favorite: Boolean(input.favorite),
        createdAt: timestamp,
        updatedAt: timestamp,
        origin: safeOrigin(input.origin),
      }
      await this._persist()
      await this._snapshot(uid, 'created')
      return this._getUnlocked(uid)
    })
  }

  async saveActive(uid, input = {}) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      if (raw.state !== 'active') throw new AppError('NOT_ACTIVE', 'Only an enabled skill can be edited directly.', { status: 409 })
      if (input.expectedHash && input.expectedHash !== sha256Text(raw.content)) {
        throw new AppError('STALE_CONTENT', 'The skill changed on disk since it was opened. Reload it before saving.', { status: 409 })
      }
      const merged = this._mergedDraftInput(raw, input)
      const parsed = parseSkillMarkdown(merged.content)
      const nextName = parsed.ok && typeof parsed.data.name === 'string' ? parsed.data.name : ''
      validateName(nextName)
      const report = validateSkill({
        content: merged.content,
        files: raw.entries.map((e) => ({ ...e, path: e.path })),
        dirName: raw.isDirectory ? nextName : undefined,
      })
      await this._validateOrThrow(report, { acknowledgeWarnings: input.acknowledgeWarnings })
      if (nextName !== raw.rec.name) {
        const conflict = await this._conflictByName(nextName, uid)
        if (conflict) throw new AppError('NAME_CONFLICT', 'Another skill already uses this name.', { status: 409, details: { name: nextName } })
      }
      const targetEntry = raw.isDirectory ? nextName : `${nextName}.md`
      const targetPath = path.join(this.skillsRoot, targetEntry)
      if (targetEntry !== raw.rec.entry && await pathExists(targetPath)) {
        throw new AppError('NAME_CONFLICT', 'A skill directory or file already uses this name.', { status: 409, details: { name: nextName } })
      }
      await this._snapshot(uid, 'before-save')
      if (raw.isDirectory) {
        await writeFileAtomic(path.join(raw.location, 'SKILL.md'), merged.content)
        if (targetEntry !== raw.rec.entry) await movePath(raw.location, targetPath)
      } else {
        if (targetEntry !== raw.rec.entry) {
          await writeFileAtomic(targetPath, merged.content)
          await removePath(raw.location)
        } else {
          await writeFileAtomic(raw.location, merged.content)
        }
      }
      raw.rec.entry = targetEntry
      raw.rec.name = nextName
      raw.rec.updatedAt = this.timestamp()
      await this._persist()
      await this._snapshot(uid, 'save')
      return this._getUnlocked(uid)
    })
  }

  async copyToDraft(uid, input = {}) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      let files
      if (raw.state === 'readonly') {
        const content = raw.content?.startsWith('---') ? raw.content : composeSkillMarkdown(raw.parsed.data ?? pickFields(raw.parsed.data ?? {}), raw.content ?? '')
        files = new Map()
        if (raw.resourceBasePath) {
          try {
            const tree = normalizeReadTreeResult(await readTree(raw.resourceBasePath))
            for (const [rel, data] of tree.files) {
              if (rel === 'SKILL.md' || isLikelySecretFile(rel)) continue
              files.set(rel, data)
            }
          } catch { /* unreadable resources are skipped; the instruction file is still copied */ }
        }
        files.set('SKILL.md', Buffer.from(content, 'utf8'))
      } else {
        const tree = normalizeReadTreeResult(await readTree(raw.location))
        files = tree.files
      }
      const content = new TextDecoder().decode(files.get('SKILL.md') ?? new Uint8Array())
      const parsed = parseSkillMarkdown(content)
      const originalName = parsed.ok && typeof parsed.data.name === 'string' ? parsed.data.name : raw.rec?.name ?? 'skill'
      let nextName = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : ''
      if (nextName) validateName(nextName)
      else {
        let suffix = 1
        do {
          nextName = `${originalName}-copy${suffix === 1 ? '' : `-${suffix}`}`
          suffix += 1
        } while (await this._conflictByName(nextName) || Object.values(this.state.drafts).some((d) => d.name === nextName && !d.trashed))
      }
      files.set('SKILL.md', Buffer.from(renameSkillMarkdown(content, nextName), 'utf8'))
      const newUid = this.idGenerator()
      const timestamp = this.timestamp()
      await writeTree(path.join(this.draftsRoot, newUid), files)
      this.state.drafts[newUid] = {
        name: nextName,
        origin: 'copy',
        createdAt: timestamp,
        updatedAt: timestamp,
        tags: normalizeTags(raw.rec?.tags),
        favorite: false,
        trashed: false,
      }
      await this._persist()
      return this._getUnlocked(newUid)
    })
  }

  async publishDraft(uid, { replace = false, acknowledgeWarnings = false, expectedContentHash, expectedPackageHash, expectedReplaceUid } = {}) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      if (raw.state !== 'draft') throw new AppError('NOT_DRAFT', 'Only a draft can be published.', { status: 409 })
      const tree = normalizeReadTreeResult(await readTree(raw.location))
      const files = tree.files
      const content = new TextDecoder().decode(files.get('SKILL.md') ?? new Uint8Array())
      const currentContentHash = content ? sha256Text(content) : ''
      if (typeof expectedContentHash === 'string' && expectedContentHash !== currentContentHash) {
        throw new AppError('CHANGED_DURING_CONFIRMATION', 'The draft changed during confirmation. Nothing was published; review it again.', { status: 409 })
      }
      if (typeof expectedPackageHash === 'string' && expectedPackageHash !== hashFileMap(files)) {
        throw new AppError('CHANGED_DURING_CONFIRMATION', 'The draft changed during confirmation. Nothing was published; review it again.', { status: 409 })
      }
      const parsed = parseSkillMarkdown(content)
      const name = parsed.ok && typeof parsed.data.name === 'string' ? parsed.data.name : ''
      validateName(name)
      const entries = [...files].map(([rel, data]) => ({ path: rel, size: data.length }))
      const report = validateSkill({ content, files: entries, dirName: name })
      await this._validateOrThrow(report, { acknowledgeWarnings })
      const conflictUid = await this._conflictByName(name)
      if (expectedReplaceUid && conflictUid && conflictUid !== expectedReplaceUid) {
        throw new AppError('CHANGED_DURING_CONFIRMATION', 'The skill that would be replaced changed during confirmation. Nothing was published; review it again.', { status: 409 })
      }
      if (conflictUid && !replace) {
        throw new AppError('NAME_CONFLICT', 'An enabled or disabled skill already has this name.', { status: 409, details: { name, conflictId: conflictUid } })
      }
      const target = path.join(this.skillsRoot, name)
      const targetFlat = path.join(this.skillsRoot, `${name}.md`)
      let replaced = null
      if (conflictUid) {
        replaced = await this._findRaw(conflictUid)
        if (!['active', 'disabled'].includes(replaced.state)) {
          throw new AppError('NAME_CONFLICT', 'A skill with this name already exists.', { status: 409, details: { name } })
        }
      }
      const occupied = async (candidate) => await pathExists(candidate) && !(replaced && path.resolve(replaced.location) === path.resolve(candidate))
      // Both targets are checked before the old skill is moved: a failed
      // replace must never orphan the existing live skill in the recycle bin.
      if (await occupied(target) || await occupied(targetFlat)) {
        throw new AppError('NAME_CONFLICT', 'A skill with this name already exists on disk.', { status: 409, details: { name } })
      }
      if (replaced) await this._trashPublished(replaced.uid)
      try {
        await writeTree(target, files)
      } catch (error) {
        if (replaced && replaced.rec.state === 'trash') {
          try {
            const previousLocation = replaced.rec.beforeTrash === 'disabled'
              ? path.join(this.disabledRoot, replaced.uid)
              : path.join(this.skillsRoot, replaced.rec.entry)
            await movePath(path.join(this.trashRoot, replaced.uid), previousLocation)
            replaced.rec.state = replaced.rec.beforeTrash
            delete replaced.rec.beforeTrash
            await this._persist()
          } catch { /* keep the recoverable trash copy if the rollback itself fails */ }
        }
        throw error
      }
      const draftRec = this.state.drafts[uid]
      delete this.state.drafts[uid]
      const timestamp = this.timestamp()
      this.state.published[uid] = {
        name,
        entry: name,
        state: 'active',
        tags: normalizeTags(draftRec.tags),
        favorite: Boolean(draftRec.favorite),
        createdAt: draftRec.createdAt ?? timestamp,
        updatedAt: timestamp,
        origin: safeOrigin(draftRec.origin, 'human'),
        ...(draftRec.source && typeof draftRec.source === 'object' ? { source: draftRec.source } : {}),
      }
      await removePath(raw.location)
      await this._persist()
      await this._snapshot(uid, 'published')
      return this._getUnlocked(uid)
    })
  }

  async _trashPublished(uid) {
    const rec = this.state.published[uid]
    if (!rec || !['active', 'disabled'].includes(rec.state)) throw new AppError('SKILL_NOT_FOUND', 'Published skill not found.', { status: 404 })
    const source = this._publishedPath(uid, rec)
    if (!(await pathExists(source))) throw new AppError('SKILL_NOT_FOUND', 'The skill is missing on disk.', { status: 404 })
    if (rec.state === 'active') await this._snapshot(uid, 'before-delete')
    const target = path.join(this.trashRoot, uid)
    if (await pathExists(target)) await removePath(target)
    await movePath(source, target)
    rec.beforeTrash = rec.state
    rec.state = 'trash'
    rec.updatedAt = this.timestamp()
  }

  async deleteRecord(uid, { permanent = false, expectedContentHash } = {}) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      if (typeof expectedContentHash === 'string' && expectedContentHash !== (raw.content ? sha256Text(raw.content) : '')) {
        throw new AppError('CHANGED_DURING_CONFIRMATION', 'The skill changed during confirmation. Nothing was changed; review it again.', { status: 409 })
      }
      if (raw.state === 'trash') {
        if (!permanent) throw new AppError('ALREADY_TRASHED', 'This skill is already in the recycle bin.', { status: 409 })
        await removePath(path.join(this.trashRoot, uid))
        if (this.state.published[uid]) delete this.state.published[uid]
        if (this.state.drafts[uid]) delete this.state.drafts[uid]
        await removePath(path.join(this.versionsRoot, uid))
        await this._persist()
        return { ok: true, id: uid, permanent: true }
      }
      if (raw.state === 'active' || raw.state === 'disabled') {
        await this._trashPublished(uid)
      } else if (raw.state === 'draft') {
        const target = path.join(this.trashRoot, uid)
        if (await pathExists(target)) await removePath(target)
        await movePath(raw.location, target)
        raw.rec.trashed = true
        raw.rec.updatedAt = this.timestamp()
      } else {
        throw new AppError('READ_ONLY', 'Read-only skills cannot be deleted here.', { status: 403 })
      }
      await this._persist()
      return { ok: true, id: uid, state: 'trash' }
    })
  }

  async restoreTrash(uid) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      if (raw.state !== 'trash') throw new AppError('NOT_TRASHED', 'This skill is not in the recycle bin.', { status: 409 })
      const rec = raw.rec
      if (this.state.published[uid]) {
        if (rec.beforeTrash === 'disabled') {
          const target = path.join(this.disabledRoot, uid)
          if (await pathExists(target)) throw new AppError('RESTORE_CONFLICT', 'The disabled location is already occupied.', { status: 409 })
          await movePath(raw.location, target)
          rec.state = 'disabled'
        } else {
          const report = this._validation(raw.isDirectory ? { ...raw, dirName: rec.entry || rec.name } : raw)
          // Restoring to the native skill root must not bypass blocking
          // validation errors (for example an invalid backup trash item).
          await this._validateOrThrow(report, { acknowledgeWarnings: true })
          const entry = rec.entry || `${rec.name}.md`
          const target = path.join(this.skillsRoot, entry)
          if (await pathExists(target)) throw new AppError('RESTORE_CONFLICT', 'A skill already exists at the original location.', { status: 409, details: { name: rec.name } })
          await movePath(raw.location, target)
          rec.state = 'active'
          rec.entry = entry
        }
        delete rec.beforeTrash
      } else if (this.state.drafts[uid]) {
        const target = path.join(this.draftsRoot, uid)
        if (await pathExists(target)) throw new AppError('RESTORE_CONFLICT', 'The draft location is already occupied.', { status: 409 })
        await movePath(raw.location, target)
        rec.trashed = false
        delete rec.beforeTrash
      } else {
        throw new AppError('SKILL_NOT_FOUND', 'The recycle bin item has no metadata.', { status: 404 })
      }
      rec.updatedAt = this.timestamp()
      await this._persist()
      return this._getUnlocked(uid)
    })
  }

  async disable(uid, { expectedContentHash } = {}) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      if (raw.state !== 'active') throw new AppError('NOT_ACTIVE', 'Only an enabled skill can be disabled.', { status: 409 })
      if (typeof expectedContentHash === 'string' && expectedContentHash !== (raw.content ? sha256Text(raw.content) : '')) {
        throw new AppError('CHANGED_DURING_CONFIRMATION', 'The skill changed during confirmation. Nothing was changed; review it again.', { status: 409 })
      }
      await this._snapshot(uid, 'before-disable')
      const target = path.join(this.disabledRoot, uid)
      if (await pathExists(target)) await removePath(target)
      await movePath(raw.location, target)
      raw.rec.state = 'disabled'
      raw.rec.updatedAt = this.timestamp()
      await this._persist()
      return this._getUnlocked(uid)
    })
  }

  async enable(uid, { acknowledgeWarnings = false, expectedContentHash } = {}) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      if (raw.state !== 'disabled') throw new AppError('NOT_DISABLED', 'Only a disabled skill can be enabled.', { status: 409 })
      if (typeof expectedContentHash === 'string' && expectedContentHash !== (raw.content ? sha256Text(raw.content) : '')) {
        throw new AppError('CHANGED_DURING_CONFIRMATION', 'The skill changed during confirmation. Nothing was changed; review it again.', { status: 409 })
      }
      const name = raw.parsed.ok && typeof raw.parsed.data.name === 'string' ? raw.parsed.data.name : ''
      validateName(name)
      const report = this._validation(raw)
      await this._validateOrThrow(report, { acknowledgeWarnings })
      if (await this._conflictByName(name, uid)) {
        throw new AppError('NAME_CONFLICT', 'An enabled skill already uses this name.', { status: 409, details: { name } })
      }
      const wasFlat = !raw.isDirectory
      const entry = wasFlat ? `${name}.md` : name
      const target = path.join(this.skillsRoot, entry)
      if (await pathExists(target)) throw new AppError('NAME_CONFLICT', 'A skill with this name already exists on disk.', { status: 409, details: { name } })
      await movePath(raw.location, target)
      raw.rec.state = 'active'
      raw.rec.entry = entry
      raw.rec.name = name
      raw.rec.updatedAt = this.timestamp()
      await this._persist()
      await this._snapshot(uid, 'enabled')
      return this._getUnlocked(uid)
    })
  }

  async updateMeta(uid, { tags, favorite } = {}) {
    return this._run(async () => {
      if (typeof uid === 'string' && uid.startsWith('readonly:')) {
        const raw = await this._findRaw(uid)
        const current = this.state.readonlyMeta[uid] ?? { tags: [], favorite: false }
        this.state.readonlyMeta[uid] = {
          tags: tags !== undefined ? normalizeTags(tags) : normalizeTags(current.tags),
          favorite: favorite !== undefined ? Boolean(favorite) : Boolean(current.favorite),
        }
        await this._persist()
        return this._detail(raw)
      }
      const raw = await this._findRaw(uid)
      if (!raw.rec) throw new AppError('SKILL_NOT_FOUND', 'Skill not found.', { status: 404 })
      if (tags !== undefined) raw.rec.tags = normalizeTags(tags)
      if (favorite !== undefined) raw.rec.favorite = Boolean(favorite)
      await this._persist()
      return this._getUnlocked(uid)
    })
  }

  async putFile(uid, rel, data, { replace = false } = {}) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      if (!['active', 'draft'].includes(raw.state)) throw new AppError('READ_ONLY_STATE', 'Files can only be changed in an enabled skill or draft.', { status: 409 })
      if (!raw.isDirectory) throw new AppError('NEEDS_DIRECTORY', 'Flat-file skills cannot hold attachments. Save it as a directory skill first.', { status: 409 })
      const normalized = safeRelativePath(rel)
      if (normalized === null) throw new AppError('UNSAFE_PATH', 'Invalid file path.', { status: 400 })
      if (normalized === 'SKILL.md') throw new AppError('SKILL_FILE_DIRECT_EDIT', 'Edit SKILL.md through the skill editor.', { status: 409 })
      if (data.byteLength > LIMITS.fileBytes) throw new AppError('FILE_TOO_LARGE', 'The file exceeds the size limit.', { status: 413, details: { limit: LIMITS.fileBytes } })
      const target = resolveInside(raw.location, normalized).path
      await assertNoSymlinkPath(raw.location, normalized)
      if (!replace && await pathExists(target)) throw new AppError('FILE_EXISTS', 'A file with this path already exists.', { status: 409 })
      if (raw.state === 'active') await this._snapshot(uid, 'before-file-change')
      await writeFileAtomic(target, data)
      raw.rec.updatedAt = this.timestamp()
      await this._persist()
      if (raw.state === 'active') await this._snapshot(uid, 'file-change')
      return this._getUnlocked(uid)
    })
  }

  async deleteFile(uid, rel) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      if (!['active', 'draft'].includes(raw.state)) throw new AppError('READ_ONLY_STATE', 'Files can only be changed in an enabled skill or draft.', { status: 409 })
      if (!raw.isDirectory) throw new AppError('NEEDS_DIRECTORY', 'Flat-file skills cannot hold attachments.', { status: 409 })
      const normalized = safeRelativePath(rel)
      if (normalized === null) throw new AppError('UNSAFE_PATH', 'Invalid file path.', { status: 400 })
      if (normalized === 'SKILL.md') throw new AppError('SKILL_FILE_DIRECT_EDIT', 'SKILL.md cannot be deleted as an attachment.', { status: 409 })
      const target = resolveInside(raw.location, normalized).path
      await assertNoSymlinkPath(raw.location, normalized)
      if (!(await pathExists(target))) throw new AppError('FILE_NOT_FOUND', 'File not found.', { status: 404 })
      if (raw.state === 'active') await this._snapshot(uid, 'before-file-delete')
      await removePath(target)
      raw.rec.updatedAt = this.timestamp()
      await this._persist()
      if (raw.state === 'active') await this._snapshot(uid, 'file-delete')
      return this._getUnlocked(uid)
    })
  }

  async _snapshot(uid, reason) {
    const published = this.state.published[uid]
    const draft = published ? null : this.state.drafts[uid]
    const rec = published ?? draft
    if (!rec || (published && published.state !== 'active') || (draft && draft.trashed)) return null
    const source = published ? this._publishedPath(uid, rec) : this._draftPath(uid, rec)
    if (!(await pathExists(source))) return null
    const tree = normalizeReadTreeResult(await readTree(source))
    const hash = hashFileMap(tree.files)
    const root = path.join(this.versionsRoot, uid)
    let existing = []
    try { existing = await fs.readdir(root, { withFileTypes: true }) } catch {}
    const metas = []
    for (const entry of existing) {
      if (!entry.isDirectory()) continue
      try {
        const meta = await readJson(path.join(root, entry.name, 'meta.json'))
        if (meta) metas.push({ ...meta, dir: entry.name })
      } catch {}
    }
    metas.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    if (metas[0]?.hash === hash) return metas[0]
    const created = this.timestamp()
    const stamp = created.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
    let versionId = `${stamp}-${hash.slice(0, 8)}`
    if (metas.some((meta) => meta.dir === versionId)) versionId = `${versionId}-${this.idGenerator().slice(0, 6)}`
    const dir = path.join(root, versionId)
    await writeTree(path.join(dir, 'files'), tree.files)
    const parsed = parseSkillMarkdown(new TextDecoder().decode(tree.files.get('SKILL.md') ?? new Uint8Array()))
    const meta = {
      id: versionId,
      hash,
      createdAt: created,
      reason,
      name: parsed.ok && typeof parsed.data.name === 'string' ? parsed.data.name : rec.name,
      fileCount: tree.files.size,
      size: [...tree.files.values()].reduce((sum, bytes) => sum + bytes.length, 0),
    }
    await writeJsonAtomic(path.join(dir, 'meta.json'), meta)
    const all = [...metas.map((m) => m.dir), versionId].sort().reverse()
    for (const old of all.slice(MAX_VERSIONS)) await removePath(path.join(root, old))
    return meta
  }

  async listVersions(uid) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      const root = path.join(this.versionsRoot, uid)
      let entries = []
      try { entries = await fs.readdir(root, { withFileTypes: true }) } catch { return { id: uid, versions: [] } }
      const versions = []
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        try {
          const meta = await readJson(path.join(root, entry.name, 'meta.json'))
          if (meta) versions.push(meta)
        } catch {}
      }
      versions.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      return { id: uid, versions }
    })
  }

  async getVersion(uid, versionId) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      if (!this._isSafeUid(versionId)) throw new AppError('VERSION_NOT_FOUND', 'Version not found.', { status: 404 })
      const dir = path.join(this.versionsRoot, uid, versionId)
      if (!(await pathExists(dir))) throw new AppError('VERSION_NOT_FOUND', 'Version not found.', { status: 404 })
      const meta = await readJson(path.join(dir, 'meta.json'))
      const tree = normalizeReadTreeResult(await readTree(path.join(dir, 'files')))
      const content = new TextDecoder().decode(tree.files.get('SKILL.md') ?? new Uint8Array())
      const parsed = parseSkillMarkdown(content)
      return {
        ...meta,
        content,
        fields: pickFields(parsed.data ?? {}),
        files: [...tree.files].map(([rel, bytes]) => ({ path: rel, size: bytes.length })),
      }
    })
  }

  async rollbackVersion(uid, versionId, { acknowledgeWarnings = false } = {}) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      if (!['active', 'disabled', 'draft'].includes(raw.state)) throw new AppError('NOT_PUBLISHED', 'Only an enabled, disabled or draft skill can be rolled back.', { status: 409 })
      if (!this._isSafeUid(versionId)) throw new AppError('VERSION_NOT_FOUND', 'Version not found.', { status: 404 })
      const dir = path.join(this.versionsRoot, uid, versionId)
      if (!(await pathExists(dir))) throw new AppError('VERSION_NOT_FOUND', 'Version not found.', { status: 404 })
      const tree = normalizeReadTreeResult(await readTree(path.join(dir, 'files')))
      const content = new TextDecoder().decode(tree.files.get('SKILL.md') ?? new Uint8Array())
      const parsed = parseSkillMarkdown(content)
      const name = parsed.ok && typeof parsed.data.name === 'string' ? parsed.data.name : ''
      validateName(name)
      const report = validateSkill({ content, files: [...tree.files].map(([rel, data]) => ({ path: rel, size: data.length })), dirName: name })
      await this._validateOrThrow(report, { acknowledgeWarnings })
      if (raw.state === 'draft') {
        await this._snapshot(uid, 'before-rollback')
        if (raw.isDirectory) await this._restoreDirectoryInPlace(raw.location, tree.files)
        else await writeFileAtomic(raw.location, content)
        raw.rec.name = name
        raw.rec.updatedAt = this.timestamp()
        await this._persist()
        await this._snapshot(uid, 'rollback')
        return this._getUnlocked(uid)
      }
      if (raw.state === 'active') {
        if (await this._conflictByName(name, uid)) throw new AppError('NAME_CONFLICT', 'The version uses a name already taken by another skill.', { status: 409, details: { name } })
        await this._snapshot(uid, 'before-rollback')
        if (raw.isDirectory) {
          const target = path.join(this.skillsRoot, name)
          if (target !== raw.location && await pathExists(target)) throw new AppError('NAME_CONFLICT', 'The version uses a name already taken on disk.', { status: 409, details: { name } })
          if (target !== raw.location) await movePath(raw.location, target)
          await this._restoreDirectoryInPlace(target, tree.files)
          raw.rec.entry = name
        } else {
          const target = path.join(this.skillsRoot, `${name}.md`)
          if (target !== raw.location && await pathExists(target)) throw new AppError('NAME_CONFLICT', 'The version uses a name already taken on disk.', { status: 409, details: { name } })
          await writeFileAtomic(target, content)
          if (target !== raw.location) await removePath(raw.location)
          raw.rec.entry = `${name}.md`
        }
      } else {
        const target = path.join(this.disabledRoot, uid)
        if (raw.isDirectory) await this._restoreDirectoryInPlace(target, tree.files)
        else await writeFileAtomic(target, content)
        raw.rec.entry = name
      }
      raw.rec.name = name
      raw.rec.updatedAt = this.timestamp()
      await this._persist()
      if (raw.state === 'active') await this._snapshot(uid, 'rollback')
      return this._getUnlocked(uid)
    })
  }

  /**
   * Reconcile managed files in place so ignored local state (.git,
   * node_modules, symlinks, oversized files) is never deleted by rollback.
   * Snapshots hold only the files Skill Foundry manages.
   */
  async _restoreDirectoryInPlace(root, snapshot) {
    const current = normalizeReadTreeResult(await readTree(root))
    for (const rel of current.files.keys()) {
      if (!snapshot.has(rel)) {
        await assertNoSymlinkPath(root, rel)
        await fs.rm(resolveInside(root, rel).path, { force: true })
      }
    }
    for (const [rel, data] of snapshot) {
      await assertNoSymlinkPath(root, rel)
      const target = resolveInside(root, rel).path
      let stat = null
      try { stat = await fs.lstat(target) } catch (error) { if (error?.code !== 'ENOENT') throw error }
      if (stat?.isDirectory()) await fs.rm(target, { recursive: true, force: true })
      await writeFileAtomic(target, data)
    }
  }

  async exportSkill(uid) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      if (!['active', 'disabled'].includes(raw.state)) throw new AppError('NOT_PUBLISHED', 'Only an enabled or disabled published skill can be shared.', { status: 409 })
      const tree = normalizeReadTreeResult(await readTree(raw.location))
      const parsed = parseSkillMarkdown(new TextDecoder().decode(tree.files.get('SKILL.md') ?? new Uint8Array()))
      const name = parsed.ok && typeof parsed.data.name === 'string' ? parsed.data.name : raw.rec.name
      const files = new Map()
      for (const [rel, data] of tree.files) files.set(`${name}/${rel}`, data)
      const zip = packZip(files)
      return { filename: `${name}.zip`, mime: 'application/zip', bytes: zip.length, dataBase64: bytesToBase64(zip) }
    })
  }

  async _buildLibraryArchive() {
    const active = await this._scanActive()
    const disabled = await this._scanPublishedByState(['disabled'])
    const drafts = await this._scanDrafts()
    const trashPub = await this._scanPublishedByState(['trash'])
    const trashDraft = (await this._scanDrafts({ includeTrash: true })).filter((raw) => raw.state === 'trash')
    const archive = new Map()
    const putTree = async (prefix, raw) => {
      const tree = normalizeReadTreeResult(await readTree(raw.location))
      for (const [rel, data] of tree.files) archive.set(`${prefix}/${rel}`, data)
    }
    for (const raw of active) await putTree(`active/${raw.rec.entry}${raw.isDirectory ? '' : ''}`, raw)
    // Flat active files were exported as active/<entry>/SKILL.md above for a
    // uniform, easy-to-validate backup layout.
    for (const raw of disabled) await putTree(`disabled/${raw.uid}`, raw)
    for (const raw of drafts) await putTree(`drafts/${raw.uid}`, raw)
    for (const raw of [...trashPub, ...trashDraft]) await putTree(`trash/${raw.uid}`, raw)
    let versionUids = []
    try { versionUids = await fs.readdir(this.versionsRoot, { withFileTypes: true }) } catch {}
    for (const entry of versionUids) {
      if (!entry.isDirectory()) continue
      const tree = normalizeReadTreeResult(await readTree(path.join(this.versionsRoot, entry.name)))
      for (const [rel, data] of tree.files) archive.set(`versions/${entry.name}/${rel}`, data)
    }
    const manifest = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: this.timestamp(),
      plugin: 'dsh-skill-foundry',
      counts: { active: active.length, disabled: disabled.length, drafts: drafts.length, trash: trashPub.length + trashDraft.length },
    }
    archive.set('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n'))
    archive.set('state.json', Buffer.from(JSON.stringify(this.state, null, 2) + '\n'))
    return { zip: packZip(archive), manifest }
  }

  async exportLibrary() {
    return this._run(async () => {
      const { zip } = await this._buildLibraryArchive()
      const stamp = this.timestamp().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
      return { filename: `skill-foundry-backup-${stamp}.zip`, mime: 'application/zip', bytes: zip.length, dataBase64: bytesToBase64(zip) }
    })
  }

  _archiveFiles(files, prefix) {
    const out = new Map()
    for (const [name, data] of files) {
      if (name === prefix) {
        out.set('SKILL.md', data)
      } else if (name.startsWith(prefix + '/')) {
        out.set(name.slice(prefix.length + 1), data)
      }
    }
    return out
  }

  _parseBackup(bytes) {
    const files = unpackZip(bytes)
    const manifestText = textEntry(files, 'manifest.json')
    const stateText = textEntry(files, 'state.json')
    if (!manifestText || !stateText) throw new AppError('BACKUP_INVALID', 'This ZIP is not a Skill Foundry full backup.', { status: 422 })
    let manifest
    let state
    try { manifest = JSON.parse(manifestText); state = JSON.parse(stateText) } catch {
      throw new AppError('BACKUP_INVALID', 'The backup manifest is not valid JSON.', { status: 422 })
    }
    if (manifest?.format !== BACKUP_FORMAT || manifest?.version !== BACKUP_VERSION) {
      throw new AppError('BACKUP_VERSION_UNSUPPORTED', 'This backup format is not supported by this version.', { status: 422 })
    }
    if (!state || typeof state !== 'object' || state.version !== 1) throw new AppError('BACKUP_INVALID', 'The backup state is malformed.', { status: 422 })
    if (state.published !== undefined && !isPlainObject(state.published)) throw new AppError('BACKUP_INVALID', 'The backup state is malformed.', { status: 422 })
    if (state.drafts !== undefined && !isPlainObject(state.drafts)) throw new AppError('BACKUP_INVALID', 'The backup state is malformed.', { status: 422 })
    const items = []
    const versionSets = new Map()
    const seenPublishedNames = new Set()
    for (const [oldUid, raw] of Object.entries(state.published ?? {})) {
      if (!this._isSafeUid(oldUid) || !raw || !['active', 'disabled', 'trash'].includes(raw.state)) continue
      if (typeof raw.name !== 'string' || !NAME_PATTERN.test(raw.name)) continue
      let prefix
      if (raw.state === 'active') prefix = `active/${raw.entry ?? raw.name}`
      else if (raw.state === 'disabled') prefix = `disabled/${oldUid}`
      else prefix = `trash/${oldUid}`
      let tree = this._archiveFiles(files, prefix)
      if (!tree.has('SKILL.md') && raw.state === 'active') tree = this._archiveFiles(files, `active/${raw.name}`)
      if (!tree.has('SKILL.md')) continue
      if (raw.state !== 'trash') {
        if (seenPublishedNames.has(raw.name)) throw new AppError('BACKUP_INVALID', 'The backup contains duplicate published skill names.', { status: 422 })
        seenPublishedNames.add(raw.name)
      }
      items.push({ oldUid, kind: 'published', rec: { ...raw, name: raw.name }, files: tree })
    }
    for (const [oldUid, raw] of Object.entries(state.drafts ?? {})) {
      if (!this._isSafeUid(oldUid) || !raw || typeof raw.name !== 'string') continue
      const prefix = raw.trashed ? `trash/${oldUid}` : `drafts/${oldUid}`
      const tree = this._archiveFiles(files, prefix)
      if (!tree.has('SKILL.md')) continue
      items.push({ oldUid, kind: 'draft', rec: { ...raw }, files: tree })
    }
    for (const [oldUid, data] of files) {
      if (!oldUid.startsWith('versions/')) continue
      const rest = oldUid.slice('versions/'.length)
      const slash = rest.indexOf('/')
      if (slash <= 0) continue
      const uid = rest.slice(0, slash)
      const rel = rest.slice(slash + 1)
      if (!versionSets.has(uid)) versionSets.set(uid, new Map())
      versionSets.get(uid).set(rel, data)
    }
    for (const item of items) {
      const isLive = item.kind === 'published' && ['active', 'disabled'].includes(item.rec.state)
      if (!isLive) {
        item.validation = { ok: true, errors: [], warnings: [] }
        continue
      }
      const content = new TextDecoder().decode(item.files.get('SKILL.md') ?? new Uint8Array())
      const entries = [...item.files].map(([rel, data]) => ({ path: rel, size: data.length }))
      const report = validateSkill({ content, files: entries, dirName: item.rec.name })
      item.validation = { ok: report.errors.length === 0, errors: report.errors, warnings: report.warnings }
    }
    return { manifest, items, versionSets }
  }

  /**
   * Work out every way a backup item may collide with this device at apply
   * time. Name collisions and path collisions are both considered because a
   * disk folder can carry a different frontmatter name from its directory.
   */
  async _restoreItemConflict(item, effectiveState, active) {
    if (!(item.kind === 'published' && ['active', 'disabled'].includes(effectiveState))) {
      return { conflict: false, conflictWith: null, canReplace: false, pathBlocked: false, multiConflict: false }
    }
    const localByName = new Map(active.map((raw) => [raw.rec.name, { id: raw.uid, state: 'active', name: raw.rec.name }]))
    for (const [uid, rec] of Object.entries(this.state.published)) {
      if (rec.state === 'disabled' && rec.name && !localByName.has(rec.name)) localByName.set(rec.name, { id: uid, state: 'disabled', name: rec.name })
    }
    const nameConflict = localByName.get(item.rec.name) ?? null
    if (effectiveState !== 'active') {
      return { conflict: Boolean(nameConflict), conflictWith: nameConflict, canReplace: Boolean(nameConflict), pathBlocked: false, multiConflict: false }
    }
    const candidates = [path.join(this.skillsRoot, item.rec.name), path.join(this.skillsRoot, `${item.rec.name}.md`)]
    let blockedPath = null
    for (const candidate of candidates) {
      if (!(await pathExists(candidate))) continue
      blockedPath = candidate
      break
    }
    if (!blockedPath) {
      return { conflict: Boolean(nameConflict), conflictWith: nameConflict, canReplace: Boolean(nameConflict), pathBlocked: false, multiConflict: false }
    }
    const resolved = path.resolve(blockedPath)
    const pathOwnerRaw = active.find((raw) => path.resolve(raw.location) === resolved) ?? null
    const pathConflict = pathOwnerRaw ? { id: pathOwnerRaw.uid, state: 'active', name: pathOwnerRaw.rec.name } : null
    if (nameConflict && pathConflict && nameConflict.id !== pathConflict.id) {
      return { conflict: true, conflictWith: nameConflict, canReplace: false, pathBlocked: false, multiConflict: true }
    }
    const conflict = nameConflict ?? pathConflict
    if (!conflict) {
      return { conflict: true, conflictWith: null, canReplace: false, pathBlocked: true, multiConflict: false }
    }
    return { conflict: true, conflictWith: conflict, canReplace: true, pathBlocked: false, multiConflict: false }
  }

  async uploadArchive(base64) {
    return this._run(async () => {
      const bytes = base64ToBytes(base64)
      let files
      try { files = unpackZip(bytes) } catch (error) {
        if (error?.code === 'ARCHIVE_INVALID') throw new AppError('ARCHIVE_INVALID', error.message, { status: 422, details: error.details })
        throw error
      }
      if (textEntry(files, 'manifest.json') && textEntry(files, 'state.json')) {
        let parsed
        try { parsed = this._parseBackup(bytes) } catch (error) {
          if (error?.code === 'ARCHIVE_INVALID') throw new AppError('ARCHIVE_INVALID', error.message, { status: 422, details: error.details })
          throw error
        }
        const local = await this._scanActive()
        const items = []
        for (const item of parsed.items) {
          const isPublished = item.kind === 'published' && item.rec.state !== 'trash'
          const originalState = item.kind === 'draft' ? (item.rec.trashed ? 'trash' : 'draft') : item.rec.state
          const downgraded = Boolean(!item.validation.ok && ['active', 'disabled'].includes(originalState))
          const effectiveState = downgraded ? 'draft' : originalState
          const collision = await this._restoreItemConflict(item, effectiveState, local)
          items.push({
            archiveUid: item.oldUid,
            kind: item.kind,
            name: item.rec.name,
            state: effectiveState,
            originalState,
            downgraded,
            origin: item.rec.origin ?? 'external',
            fileCount: item.files.size,
            size: [...item.files.values()].reduce((sum, data) => sum + data.length, 0),
            validation: {
              ok: item.validation.ok,
              errorCount: item.validation.errors.length,
              warningCount: item.validation.warnings.length,
            },
            conflict: collision.conflict,
            conflictWith: collision.conflictWith,
            canReplace: collision.canReplace,
            pathBlocked: collision.pathBlocked,
            multiConflict: collision.multiConflict,
          })
        }
        const token = randomUUID()
        this.pendingRestores.set(token, { expires: Date.now() + 30 * 60 * 1000, parsed })
        for (const [key, pending] of this.pendingRestores) if (pending.expires < Date.now()) this.pendingRestores.delete(key)
        return {
          kind: 'backup',
          token,
          exportedAt: parsed.manifest.exportedAt,
          counts: parsed.manifest.counts,
          items,
          conflicts: items.filter((item) => item.conflict),
        }
      }
      // A plain skill ZIP: support a single top-level SKILL.md or one or more
      // top-level skill directories. Nothing becomes visible until published.
      const candidates = []
      if (files.has('SKILL.md')) candidates.push({ prefix: '', files: new Map(files) })
      else {
        const roots = new Set()
        for (const name of files.keys()) {
          if (!name.endsWith('/SKILL.md')) continue
          const parts = name.split('/')
          if (parts.length === 2) roots.add(parts[0])
        }
        for (const root of roots) candidates.push({ prefix: root, files: this._archiveFiles(files, root) })
      }
      if (candidates.length === 0) throw new AppError('ARCHIVE_NO_SKILLS', 'No SKILL.md was found in this archive.', { status: 422 })
      if (candidates.length > 50) throw new AppError('ARCHIVE_TOO_MANY_SKILLS', 'Import at most 50 skills at a time.', { status: 422 })
      const created = []
      const skipped = []
      for (const candidate of candidates) {
        const content = new TextDecoder().decode(candidate.files.get('SKILL.md') ?? new Uint8Array())
        const parsed = parseSkillMarkdown(content)
        if (!parsed.ok || typeof parsed.data.name !== 'string' || !NAME_PATTERN.test(parsed.data.name)) {
          skipped.push({ name: candidate.prefix || 'SKILL.md', reason: 'invalid_frontmatter' })
          continue
        }
        const uid = this.idGenerator()
        const timestamp = this.timestamp()
        await writeTree(path.join(this.draftsRoot, uid), candidate.files)
        this.state.drafts[uid] = {
          name: parsed.data.name,
          origin: 'import',
          createdAt: timestamp,
          updatedAt: timestamp,
          tags: [],
          favorite: false,
          trashed: false,
          importedFrom: 'zip',
        }
        created.push(uid)
      }
      if (created.length) await this._persist()
      const drafts = []
      for (const uid of created) drafts.push(this._detail(await this._findRaw(uid)))
      return { kind: 'skills', drafts, skipped }
    })
  }

  /**
   * Import one skill package into an isolated draft with provenance. Archive
   * safety checks already ran in unpackZip; validation findings stay visible
   * on the draft and never enable it automatically.
   */
  _singleSkillArchive(bytes) {
    const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
    let files
    try { files = unpackZip(data) } catch (error) {
      if (error?.code === 'ARCHIVE_INVALID') throw new AppError('ARCHIVE_INVALID', error.message, { status: 422, details: error.details })
      throw error
    }
    const candidates = []
    if (files.has('SKILL.md')) candidates.push({ prefix: '', files: new Map(files) })
    else {
      const roots = new Set()
      for (const name of files.keys()) {
        if (!name.endsWith('/SKILL.md')) continue
        const parts = name.split('/')
        if (parts.length === 2) roots.add(parts[0])
      }
      for (const root of roots) candidates.push({ prefix: root, files: this._archiveFiles(files, root) })
    }
    if (candidates.length === 0) throw new AppError('ARCHIVE_NO_SKILLS', 'No SKILL.md was found in this archive.', { status: 422 })
    if (candidates.length > 1) throw new AppError('ARCHIVE_MULTIPLE_SKILLS', 'This import expects a single-skill package.', { status: 422 })
    const candidate = candidates[0]
    const content = new TextDecoder().decode(candidate.files.get('SKILL.md') ?? new Uint8Array())
    const parsed = parseSkillMarkdown(content)
    if (!parsed.ok || typeof parsed.data.name !== 'string' || !NAME_PATTERN.test(parsed.data.name)) {
      throw new AppError('ARCHIVE_INVALID_SKILL', 'SKILL.md frontmatter does not contain a valid skill name.', { status: 422 })
    }
    return { files: candidate.files, content, parsed, name: parsed.data.name }
  }

  async _fileHashOfRaw(raw) {
    if (raw.isDirectory) return hashFileMap(normalizeReadTreeResult(await readTree(raw.location)).files)
    return hashFileMap(new Map([['SKILL.md', await fs.readFile(raw.location)]]))
  }

  async getSourceState(uid) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      const source = raw.rec.source && typeof raw.rec.source === 'object' ? raw.rec.source : null
      const currentHash = await this._fileHashOfRaw(raw)
      return { id: uid, source, currentHash, snapshotHash: source?.snapshotHash ?? null, locallyModified: Boolean(source?.snapshotHash && source.snapshotHash !== currentHash) }
    })
  }

  async importSkillArchive(bytes, { source = null, importedFrom = 'zip', tags = [] } = {}) {
    return this._run(async () => {
      const candidate = this._singleSkillArchive(bytes)
      const parsed = candidate.parsed
      const uid = this.idGenerator()
      const timestamp = this.timestamp()
      await writeTree(path.join(this.draftsRoot, uid), candidate.files)
      const snapshotHash = hashFileMap(candidate.files)
      this.state.drafts[uid] = {
        name: parsed.data.name,
        origin: 'import',
        createdAt: timestamp,
        updatedAt: timestamp,
        tags: normalizeTags(tags),
        favorite: false,
        trashed: false,
        importedFrom,
        ...(source && typeof source === 'object' ? { source: { ...source, snapshotHash, installedAt: source.installedAt ?? timestamp } } : {}),
      }
      await this._persist()
      return this._detail(await this._findRaw(uid))
    })
  }

  /**
   * Apply a verified source update only when the local skill still equals the
   * last imported snapshot. Edited local content is never overwritten here.
   */
  async updateFromArchive(uid, bytes, { source, acknowledgeWarnings = false } = {}) {
    return this._run(async () => {
      const raw = await this._findRaw(uid)
      this._assertEditable(raw)
      if (!['active', 'disabled', 'draft'].includes(raw.state)) throw new AppError('UPDATE_NOT_EDITABLE', 'This skill cannot be updated in place.', { status: 409 })
      const oldSource = raw.rec.source
      if (!oldSource?.snapshotHash) throw new AppError('NO_SOURCE', 'This skill has no recorded import source to update from.', { status: 409 })
      const currentHash = await this._fileHashOfRaw(raw)
      if (currentHash !== oldSource.snapshotHash) throw new AppError('LOCAL_CHANGES', 'This skill has local edits. Save the remote version as a separate draft instead.', { status: 409 })
      const candidate = this._singleSkillArchive(bytes)
      if (candidate.name !== raw.rec.name) throw new AppError('UPDATE_NAME_CHANGED', 'The remote skill name changed. Save it as a separate draft instead.', { status: 409 })
      const entries = [...candidate.files].map(([rel, data]) => ({ path: rel, size: data.length }))
      const report = validateSkill({ content: candidate.content, files: entries, dirName: candidate.name })
      await this._validateOrThrow(report, { acknowledgeWarnings })
      const timestamp = this.timestamp()
      const snapshotHash = hashFileMap(candidate.files)
      await this._snapshot(uid, 'before-source-update')
      if (raw.isDirectory) await this._restoreDirectoryInPlace(raw.location, candidate.files)
      else await writeFileAtomic(raw.location, candidate.content)
      raw.rec.updatedAt = timestamp
      raw.rec.name = candidate.name
      raw.rec.source = { ...source, snapshotHash, installedAt: oldSource.installedAt ?? timestamp, updatedAt: timestamp }
      await this._persist()
      await this._snapshot(uid, 'source-update')
      return this._getUnlocked(uid)
    })
  }

  async applyRestore(token, decisions = {}) {
    return this._run(async () => {
      const pending = this.pendingRestores.get(token)
      if (!pending || pending.expires < Date.now()) throw new AppError('RESTORE_EXPIRED', 'This restore preview has expired. Upload the backup again.', { status: 410 })
      const { parsed } = pending
      const backup = await this._buildLibraryArchive()
      const backupName = `pre-restore-${this.timestamp().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}.zip`
      await writeFileAtomic(path.join(this.backupsRoot, backupName), backup.zip)
      const active = await this._scanActive()
      const localByName = new Map(active.map((raw) => [raw.rec.name, raw.uid]))
      for (const [uid, rec] of Object.entries(this.state.published)) {
        if (rec.state === 'disabled' && rec.name && !localByName.has(rec.name)) localByName.set(rec.name, uid)
      }
      const summary = { imported: 0, replaced: 0, renamed: 0, kept: 0, downgraded: 0 }
      for (const item of parsed.items) {
        let files = new Map(item.files)
        let name = item.rec.name
        const originalState = item.kind === 'published' ? item.rec.state : (item.rec.trashed ? 'trash' : 'draft')
        let state = originalState
        const downgraded = Boolean(item.kind === 'published' && !item.validation.ok && ['active', 'disabled'].includes(originalState))
        if (downgraded) state = 'draft'
        const collision = await this._restoreItemConflict(item, state, active)
        let decision = 'import'
        if (collision.conflict) {
          decision = ['keep', 'replace', 'rename'].includes(decisions[item.oldUid]) ? decisions[item.oldUid] : 'keep'
          if (decision === 'keep') { summary.kept += 1; continue }
          if (decision === 'replace') {
            if (!collision.canReplace || !collision.conflictWith) {
              throw new AppError('RESTORE_CONFLICT', 'This item conflicts with a local path or more than one local skill and cannot be replaced automatically. Keep it or restore it under a new name.', { status: 409, details: { name } })
            }
            const conflictUid = collision.conflictWith.id
            const rec = this.state.published[conflictUid]
            if (rec && ['active', 'disabled'].includes(rec.state)) {
              await this._trashPublished(conflictUid)
              summary.replaced += 1
            }
            localByName.delete(collision.conflictWith.name)
            const trashedIndex = active.findIndex((raw) => raw.uid === conflictUid)
            if (trashedIndex >= 0) active.splice(trashedIndex, 1)
          } else if (decision === 'rename') {
            const bounded = (suffix) => {
              const room = LIMITS.name - suffix.length
              return room > 0 ? `${name.slice(0, room).replace(/-+$/, '') || 'skill'}${suffix}` : `skill${suffix}`.slice(0, LIMITS.name)
            }
            let candidate = bounded('-restored')
            let index = 2
            while (localByName.has(candidate) || parsed.items.some((it) => it !== item && it.rec.name === candidate && it.kind === 'published' && it.rec.state !== 'trash')) {
              candidate = bounded(`-restored-${index++}`)
            }
            const content = new TextDecoder().decode(files.get('SKILL.md') ?? new Uint8Array())
            files.set('SKILL.md', Buffer.from(renameSkillMarkdown(content, candidate), 'utf8'))
            name = candidate
            summary.renamed += 1
            localByName.set(name, null)
          }
        }
        const newUid = this.idGenerator()
        const timestamp = this.timestamp()
        if (item.kind === 'published' && state !== 'draft') {
          const rec = item.rec
          const effectiveState = ['active', 'disabled', 'trash'].includes(state) ? state : 'active'
          if (effectiveState === 'active') {
            const targetDir = path.join(this.skillsRoot, name)
            const targetFlat = path.join(this.skillsRoot, `${name}.md`)
            if (await pathExists(targetDir) || await pathExists(targetFlat)) {
              throw new AppError('RESTORE_CONFLICT', 'A path with this skill name is still occupied. Nothing was written for this item.', { status: 409, details: { name } })
            }
          }
          const destination = state === 'active'
            ? path.join(this.skillsRoot, name)
            : effectiveState === 'disabled' ? path.join(this.disabledRoot, newUid) : path.join(this.trashRoot, newUid)
          await writeTree(destination, files)
          this.state.published[newUid] = {
            name,
            entry: name,
            state: effectiveState,
            tags: normalizeTags(rec.tags),
            favorite: Boolean(rec.favorite),
            createdAt: rec.createdAt ?? timestamp,
            updatedAt: rec.updatedAt ?? timestamp,
            origin: safeOrigin(rec.origin, 'import'),
            ...(effectiveState === 'trash' ? { beforeTrash: rec.beforeTrash === 'disabled' ? 'disabled' : 'active' } : {}),
          }
          if (effectiveState === 'active') localByName.set(name, newUid)
          if (effectiveState === 'active') active.push({ uid: newUid, rec: { name }, location: destination })
        } else {
          const rec = item.rec
          const trashed = item.kind === 'draft' && Boolean(rec.trashed)
          const destination = trashed ? path.join(this.trashRoot, newUid) : path.join(this.draftsRoot, newUid)
          await writeTree(destination, files)
          this.state.drafts[newUid] = {
            name,
            origin: safeOrigin(rec.origin, 'import'),
            createdAt: rec.createdAt ?? timestamp,
            updatedAt: rec.updatedAt ?? timestamp,
            tags: normalizeTags(rec.tags),
            favorite: Boolean(rec.favorite),
            trashed,
          }
          if (downgraded) summary.downgraded += 1
        }
        const versions = parsed.versionSets.get(item.oldUid)
        if (versions?.size) await writeTree(path.join(this.versionsRoot, newUid), versions)
        summary.imported += 1
      }
      await this._persist()
      this.pendingRestores.delete(token)
      return { summary, preRestoreBackup: backupName }
    })
  }
}
