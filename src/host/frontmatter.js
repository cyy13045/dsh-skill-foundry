import YAML from 'yaml'

/** Keys this workbench edits explicitly. Everything else is carried through. */
export const MANAGED_KEYS = ['name', 'description', 'license', 'compatibility', 'allowed-tools', 'metadata']

const OPEN = /^---\r?\n/
const CLOSE = /\r?\n---(?:\r?\n|$)/

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Detect cycles created by YAML anchor/alias references without recursing. */
function hasCyclicReference(root) {
  if (!root || typeof root !== 'object') return false
  const onPath = new Set()
  const stack = [[root, false]]
  while (stack.length > 0) {
    const [value, exiting] = stack.pop()
    if (!value || typeof value !== 'object') continue
    if (exiting) {
      onPath.delete(value)
      continue
    }
    if (onPath.has(value)) return true
    onPath.add(value)
    stack.push([value, true])
    const children = Array.isArray(value) ? value : Object.values(value)
    for (const child of children) if (child && typeof child === 'object') stack.push([child, false])
  }
  return false
}

/**
 * Parse a SKILL.md document into YAML frontmatter and Markdown body.
 * Never throws: malformed input is returned with a diagnostic.
 */
export function parseSkillMarkdown(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, data: {}, body: '', error: 'not_text', rawFrontmatter: '' }
  }
  const content = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
  const open = OPEN.exec(content)
  if (!open) {
    return { ok: false, data: {}, body: content, error: 'missing_frontmatter', rawFrontmatter: '' }
  }
  const rest = content.slice(open[0].length)
  const close = CLOSE.exec(rest)
  if (!close) {
    return { ok: false, data: {}, body: rest, error: 'unclosed_frontmatter', rawFrontmatter: '' }
  }
  const source = rest.slice(0, close.index)
  const body = rest.slice(close.index + close[0].length)
  try {
    const document = YAML.parseDocument(source, { prettyErrors: false, uniqueKeys: true, maxAliasCount: 50 })
    if (document.errors.length > 0) {
      return { ok: false, data: {}, body, error: 'invalid_yaml', rawFrontmatter: source, detail: document.errors[0].message }
    }
    const data = document.toJS({ maxAliasCount: 50 })
    if (!isPlainObject(data)) {
      return { ok: false, data: {}, body, error: 'frontmatter_not_object', rawFrontmatter: source }
    }
    if (hasCyclicReference(data)) {
      return { ok: false, data: {}, body, error: 'invalid_yaml', rawFrontmatter: source, detail: 'Cyclic YAML aliases are not allowed.' }
    }
    return { ok: true, data, body, rawFrontmatter: source }
  } catch (error) {
    return { ok: false, data: {}, body, error: 'invalid_yaml', rawFrontmatter: source, detail: String(error?.message ?? error) }
  }
}

/** Convert the editable field names used by the UI into standard frontmatter. */
export function fieldsToFrontmatter(fields = {}, extra = {}) {
  const result = {}
  for (const key of ['name', 'description', 'license', 'compatibility', 'allowed-tools', 'metadata']) {
    const value = fields[key] !== undefined ? fields[key] : fields[key === 'allowed-tools' ? 'allowedTools' : key]
    if (value !== undefined && value !== null && value !== '') result[key] = value
  }
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (MANAGED_KEYS.includes(key) || value === undefined) continue
    result[key] = value
  }
  return result
}

/** Serialize a canonical SKILL.md from editable fields and a Markdown body. */
export function composeSkillMarkdown(fields, body, extra = {}) {
  const frontmatter = fieldsToFrontmatter(fields, extra)
  let yaml
  try {
    yaml = YAML.stringify(frontmatter, { lineWidth: 0, indent: 2 }).trimEnd()
  } catch {
    yaml = 'name: ""\ndescription: ""'
  }
  const normalizedBody = String(body ?? '').replace(/^\r?\n+/, '').replace(/\r\n/g, '\n').trimEnd()
  return `---\n${yaml}\n---\n\n${normalizedBody}\n`
}

/**
 * Replace only the description scalar in an existing SKILL.md. The Markdown
 * body and every other frontmatter entry are kept as they were written; YAML
 * comments and ordering are preserved by editing the parsed document in place.
 */
export function replaceDescriptionMarkdown(raw, description) {
  if (typeof raw !== 'string') throw new Error('SKILL.md is not text')
  if (typeof description !== 'string' || !description.trim() || /[\r\n]/.test(description)) {
    throw new Error('Description must be one non-empty line.')
  }
  const bom = raw.charCodeAt(0) === 0xfeff ? '\ufeff' : ''
  const content = bom ? raw.slice(1) : raw
  const open = OPEN.exec(content)
  if (!open) throw new Error('SKILL.md has no frontmatter.')
  const rest = content.slice(open[0].length)
  const close = CLOSE.exec(rest)
  if (!close) throw new Error('SKILL.md frontmatter is not closed.')
  const source = rest.slice(0, close.index)
  const document = YAML.parseDocument(source, { prettyErrors: false, uniqueKeys: true, maxAliasCount: 50 })
  if (document.errors.length > 0 || !YAML.isMap(document.contents)) throw new Error('SKILL.md frontmatter is not a valid mapping.')
  document.set('description', description.trim())
  if (document.errors.length > 0) throw new Error(document.errors[0].message)
  const next = document.toString({ lineWidth: 0 }).replace(/\r\n/g, '\n').trimEnd()
  return `${bom}---\n${next}\n---\n${rest.slice(close.index + close[0].length)}`
}

/** Replace just the name in a frontmatter block, preserving comments and order where possible. */
export function renameSkillMarkdown(raw, nextName) {
  if (typeof raw !== 'string') return raw
  const bom = raw.charCodeAt(0) === 0xfeff ? '\ufeff' : ''
  const content = bom ? raw.slice(1) : raw
  const open = OPEN.exec(content)
  if (!open) return raw
  const rest = content.slice(open[0].length)
  const close = CLOSE.exec(rest)
  if (!close) return raw
  const source = rest.slice(0, close.index)
  const body = rest.slice(close.index)
  try {
    const document = YAML.parseDocument(source, { prettyErrors: false, uniqueKeys: true })
    if (document.errors.length > 0 || !YAML.isMap(document.contents)) return raw
    document.set('name', nextName)
    return bom + content.slice(0, open[0].length) + String(document).trimEnd() + body
  } catch {
    return raw
  }
}

/** A concise, detached frontmatter view safe to send across HTTP. */
export function pickFields(data) {
  return {
    name: typeof data.name === 'string' ? data.name : '',
    description: typeof data.description === 'string' ? data.description : '',
    license: typeof data.license === 'string' ? data.license : '',
    compatibility: typeof data.compatibility === 'string' ? data.compatibility : '',
    allowedTools: typeof data['allowed-tools'] === 'string'
      ? data['allowed-tools']
      : Array.isArray(data['allowed-tools']) ? data['allowed-tools'].join(' ') : '',
    metadata: isPlainObject(data.metadata) ? data.metadata : {},
  }
}

export function extraFrontmatter(data) {
  const out = {}
  for (const [key, value] of Object.entries(data ?? {})) {
    if (!MANAGED_KEYS.includes(key)) out[key] = value
  }
  return out
}
