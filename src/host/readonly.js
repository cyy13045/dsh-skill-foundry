import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { parseSkillMarkdown, composeSkillMarkdown } from './frontmatter.js'
import { assertNoSymlinkPath, pathExists, resolveInside, statTree } from './fs-utils.js'

function readonlyId(key) {
  return `readonly:${createHash('sha256').update(key).digest('hex').slice(0, 24)}`
}

function sessionCwds(ctx) {
  const out = new Set()
  const add = (value) => { if (typeof value === 'string' && value.trim()) out.add(path.resolve(value)) }
  try {
    for (const agent of ctx.get?.('agents')?.list?.() ?? []) {
      add(agent?.session?.cwd)
      add(agent?.session?.header?.cwd)
      add(agent?.session?.meta?.cwd)
      add(agent?.meta?.cwd)
      add(agent?.cwd)
      add(agent?.options?.cwd)
    }
  } catch {}
  try {
    for (const session of ctx.get?.('sessions')?.list?.() ?? []) {
      add(session?.cwd)
      add(session?.header?.cwd)
      add(session?.meta?.cwd)
    }
  } catch {}
  return [...out]
}

/**
 * Read-only projection of every other skill source DSH can see. User-global
 * skills under $DSH_HOME/skills are deliberately excluded because the
 * workbench manages that root directly.
 */
export class ReadonlySkills {
  constructor(ctx, { skillsRoot }) {
    this.ctx = ctx
    this.skillsRoot = path.resolve(skillsRoot)
    this.entries = new Map()
  }

  _isManaged(summary) {
    if (summary?.source === 'user-dsh') return true
    if (typeof summary?.path === 'string') {
      const resolved = path.resolve(summary.path)
      if (resolved === this.skillsRoot || resolved.startsWith(this.skillsRoot + path.sep)) return true
    }
    return false
  }

  async _rawFromDefinition(summary, cwd) {
    const def = await this.ctx.get('skills').get(summary.name, { ...(cwd ? { cwd } : {}) })
    if (!def) return null
    let content = typeof def.content === 'string' ? def.content : ''
    const parsedExisting = parseSkillMarkdown(content)
    if (!parsedExisting.ok) {
      const extra = {}
      if (typeof def.whenToUse === 'string' && def.whenToUse) extra.whenToUse = def.whenToUse
      if (def.invocation?.modelInvocable === false) extra['disable-model-invocation'] = true
      if (def.invocation?.userInvocable === false) extra['user-invocable'] = false
      content = composeSkillMarkdown({ name: def.name, description: def.description ?? '' }, content, extra)
    }
    const parsed = parseSkillMarkdown(content)
    const entries = [{ path: 'SKILL.md', size: Buffer.byteLength(content, 'utf8'), mtimeMs: 0 }]
    let totalBytes = entries[0].size
    let resourceBasePath = null
    let locationLabel = `${summary.source || 'readonly'}${summary.provider ? ` · ${summary.provider}` : ''}`
    if (summary.resourceBase?.kind === 'directory' && typeof summary.resourceBase.path === 'string') {
      const base = path.resolve(summary.resourceBase.path)
      try {
        const stat = await fs.lstat(base)
        if (stat.isDirectory()) {
          resourceBasePath = base
          const tree = await statTree(base, { maxFiles: 1000, maxBytes: 50 * 1024 * 1024 })
          entries.splice(0, entries.length, ...tree.files.map((entry) => entry.path === 'SKILL.md' ? { ...entry, size: Buffer.byteLength(content, 'utf8') } : entry))
          if (!entries.some((entry) => entry.path === 'SKILL.md')) entries.unshift({ path: 'SKILL.md', size: Buffer.byteLength(content, 'utf8'), mtimeMs: 0 })
          totalBytes = entries.reduce((sum, entry) => sum + entry.size, 0)
          locationLabel = summary.resourceBase.path
        } else if (stat.isFile()) {
          // A flat read-only skill owns only that file, never its sibling
          // skills. Do not treat the parent directory as an attachment base.
          resourceBasePath = null
          locationLabel = base
        }
      } catch {}
    }
    const rec = {
      name: def.name ?? summary.name,
      description: def.description ?? summary.description ?? '',
      origin: 'readonly',
      tags: [],
      favorite: false,
      createdAt: null,
      updatedAt: null,
      provider: summary.provider ?? def.provider ?? '',
      source: summary.source ?? def.source ?? 'readonly',
      invocation: def.invocation ?? summary.invocation ?? null,
      resourceBase: summary.resourceBase ?? def.resourceBase ?? null,
    }
    return {
      uid: summary.id,
      rec,
      state: 'readonly',
      location: resourceBasePath,
      resourceBasePath,
      isDirectory: Boolean(resourceBasePath),
      entries,
      skipped: [],
      totalBytes,
      truncated: false,
      content,
      parsed,
      dirName: undefined,
      locationLabel,
    }
  }

  async list() {
    const skills = this.ctx.get?.('skills')
    if (!skills?.list) return []
    const queries = [{ cwd: undefined }]
    for (const cwd of sessionCwds(this.ctx)) queries.push({ cwd })
    const rawByKey = new Map()
    for (const query of queries) {
      let summaries = []
      try { summaries = await skills.list(query.cwd ? { cwd: query.cwd } : {}) } catch { continue }
      for (const summary of summaries) {
        if (!summary || typeof summary.name !== 'string' || this._isManaged(summary)) continue
        const key = [summary.name, summary.provider ?? '', summary.source ?? '', summary.path ?? '', summary.resourceBase?.path ?? ''].join('|')
        if (rawByKey.has(key)) continue
        const id = readonlyId(key)
        const raw = await this._rawFromDefinition({ ...summary, id }, query.cwd)
        if (!raw) continue
        rawByKey.set(key, raw)
        this.entries.set(id, { summary: { ...summary, id }, cwd: query.cwd, raw })
      }
    }
    return [...rawByKey.values()]
  }

  async get(id) {
    if (!this.entries.has(id)) await this.list()
    const entry = this.entries.get(id)
    if (!entry) return null
    const fresh = await this._rawFromDefinition(entry.summary, entry.cwd)
    if (!fresh) return null
    this.entries.set(id, { ...entry, raw: fresh })
    return fresh
  }

  async readFile(id, rel) {
    if (!this.entries.has(id)) await this.list()
    const entry = this.entries.get(id)
    if (!entry) return null
    if (rel === 'SKILL.md') {
      const raw = await this.get(id)
      return raw ? Buffer.from(raw.content, 'utf8') : null
    }
    const base = entry.raw?.resourceBasePath
    if (!base) return null
    try {
      const target = resolveInside(base, rel).path
      await assertNoSymlinkPath(base, rel)
      if (!(await pathExists(target))) return null
      const stat = await fs.lstat(target)
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 20 * 1024 * 1024) return null
      return fs.readFile(target)
    } catch {
      return null
    }
  }
}
