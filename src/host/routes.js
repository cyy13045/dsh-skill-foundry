import { asAppError, AppError } from './errors.js'
import { getModelCatalog, resolveModel } from './ai.js'
import { templateFor } from './template.js'
import { composeSkillMarkdown, parseSkillMarkdown } from './frontmatter.js'
import { validateSkill } from './validation.js'

const MAX_BODY_BYTES = 64 * 1024 * 1024
const PLUGIN_VERSION = '0.3.0'

function reply(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
    ...extraHeaders,
  })
  res.end(body)
}

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new AppError('REQUEST_TOO_LARGE', 'Request body is too large.', { status: 413 })
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** Build the dispatch table. Exported separately so tests can use a fake ctx. */
export function createDispatcher({ ctx, library, ai, store, github, updates, shares }) {
  const actions = {
    async bootstrap(payload = {}) {
      const [listing, settings, models] = await Promise.all([library.list(), library.getSettings(), getModelCatalog(ctx)])
      return {
        plugin: { name: 'dsh-skill-foundry', version: PLUGIN_VERSION },
        library: listing,
        settings,
        models,
        template: templateFor(payload.locale ?? 'en'),
      }
    },
    'library.list': () => library.list(),
    'skill.get': (p) => library.get(p.id),
    'skill.readFile': (p) => library.readFile(p.id, p.path),
    'skill.create': (p) => library.createSkill(p.input ?? p),
    'skill.save': (p) => library.saveActive(p.id, p),
    'skill.updateDescription': (p) => library.updateDescription(p.id, { description: p.description, expectedHash: p.expectedHash, acknowledgeWarnings: Boolean(p.acknowledgeWarnings) }),
    'skill.copyToDraft': (p) => library.copyToDraft(p.id, p),
    'skill.disable': (p) => library.disable(p.id),
    'skill.enable': (p) => library.enable(p.id, { acknowledgeWarnings: Boolean(p.acknowledgeWarnings) }),
    'skill.delete': (p) => library.deleteRecord(p.id, { permanent: Boolean(p.permanent) }),
    'skill.restoreTrash': (p) => library.restoreTrash(p.id),
    'skill.updateMeta': (p) => library.updateMeta(p.id, { tags: p.tags, favorite: p.favorite }),
    'skill.validate': (p) => {
      const content = typeof p.content === 'string' ? p.content : composeSkillMarkdown(p.fields ?? {}, p.body ?? '', p.extra ?? {})
      const parsed = parseSkillMarkdown(content)
      const name = parsed.ok && typeof parsed.data.name === 'string' ? parsed.data.name : ''
      const files = [{ path: 'SKILL.md', size: Buffer.byteLength(content, 'utf8') }, ...(Array.isArray(p.files) ? p.files : [])]
      return validateSkill({ content, files, dirName: p.checkFolder === false ? undefined : name })
    },
    'draft.create': (p) => library.createDraft({ fields: p.fields, body: p.body, content: p.content, tags: p.tags, favorite: p.favorite }, { origin: 'human' }),
    'draft.save': (p) => library.saveDraft(p.id, p),
    'draft.publish': (p) => library.publishDraft(p.id, { replace: Boolean(p.replace), acknowledgeWarnings: Boolean(p.acknowledgeWarnings) }),
    'file.put': async (p) => {
      if (typeof p.dataBase64 !== 'string') throw new AppError('FILE_DATA_REQUIRED', 'File data is required.', { status: 422 })
      const data = Buffer.from(p.dataBase64, 'base64')
      return library.putFile(p.id, p.path, data, { replace: Boolean(p.replace) })
    },
    'file.delete': (p) => library.deleteFile(p.id, p.path),
    'versions.list': (p) => library.listVersions(p.id),
    'versions.get': (p) => library.getVersion(p.id, p.versionId),
    'versions.rollback': (p) => library.rollbackVersion(p.id, p.versionId, { acknowledgeWarnings: Boolean(p.acknowledgeWarnings) }),
    'ai.review': (p, signal) => ai.review({ ...p, signal }),
    'ai.describe': (p, signal) => ai.describe({ ...p, signal }),
    'store.config': () => store ? store.getConfig() : { url: null },
    'store.connect': (p, signal) => store.connect(p, signal),
    'store.disconnect': () => store.disconnect(),
    'store.setPolicy': (p) => store.setPolicy(p),
    'store.list': (p, signal) => store.list(p, signal),
    'store.get': (p, signal) => store.get(p, signal),
    'store.install': (p, signal) => store.install(p, signal),
    'github.startImport': (p, signal) => github.startImport(p, signal),
    'updates.check': (p, signal) => updates.check(p, signal),
    'updates.apply': (p, signal) => updates.apply({ id: p.id, acknowledgeWarnings: Boolean(p.acknowledgeWarnings) }, signal),
    'share.parse': (p, signal) => shares.parse({ url: p.url }, signal),
    'share.import': (p, signal) => shares.import({ url: p.url, confirmSwitch: Boolean(p.confirmSwitch) }, signal),
    'ai.explain': (p, signal) => ai.explain({ ...p, signal }),
    'ai.followup': (p, signal) => ai.followUp({ chatId: p.chatId, question: p.question, signal }),
    'settings.setModel': async (p) => {
      if (p.model === null) return library.setModel(null)
      const selected = await resolveModel(ctx, p.model, null)
      return library.setModel({ provider: selected.provider, model: selected.model })
    },
    'models.refresh': () => getModelCatalog(ctx),
    'template.get': (p) => templateFor(p.locale ?? 'en'),
    'archive.exportSkill': (p) => library.exportSkill(p.id),
    'archive.exportLibrary': () => library.exportLibrary(),
    'archive.upload': (p) => library.uploadArchive(p.dataBase64),
    'archive.applyRestore': (p) => library.applyRestore(p.token, p.decisions),
    async bulk(p) {
      if (!Array.isArray(p.ids) || p.ids.length === 0 || p.ids.length > 200) throw new AppError('INVALID_ARGUMENT', 'Select between 1 and 200 skills.', { status: 422 })
      const results = []
      for (const id of [...new Set(p.ids)]) {
        try {
          if (p.operation === 'disable') await library.disable(id)
          else if (p.operation === 'enable') await library.enable(id, { acknowledgeWarnings: Boolean(p.acknowledgeWarnings) })
          else if (p.operation === 'delete') await library.deleteRecord(id)
          else if (p.operation === 'favorite' || p.operation === 'unfavorite') await library.updateMeta(id, { favorite: p.operation === 'favorite' })
          else if (p.operation === 'tagAdd' || p.operation === 'tagRemove') {
            const detail = await library.get(id)
            const tag = typeof p.tag === 'string' ? p.tag.trim().toLowerCase() : ''
            if (!tag) throw new AppError('TAG_REQUIRED', 'A tag is required.', { status: 422 })
            const tags = p.operation === 'tagAdd' ? [...detail.tags, tag] : detail.tags.filter((item) => item !== tag)
            await library.updateMeta(id, { tags })
          } else throw new AppError('INVALID_ARGUMENT', 'Unknown bulk operation.', { status: 422 })
          results.push({ id, ok: true })
        } catch (error) {
          const normalized = asAppError(error)
          results.push({ id, ok: false, error: { code: normalized.code, message: normalized.message, ...(normalized.details !== undefined ? { details: normalized.details } : {}) } })
        }
      }
      return { operation: p.operation, results, succeeded: results.filter((item) => item.ok).length, failed: results.filter((item) => !item.ok).length }
    },
  }
  return async function dispatch(action, payload, signal) {
    if (typeof action !== 'string' || !Object.hasOwn(actions, action)) throw new AppError('UNKNOWN_ACTION', 'Unknown Skill Foundry action.', { status: 404, details: { action: String(action) } })
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) throw new AppError('INVALID_PAYLOAD', 'Payload must be a JSON object.', { status: 400 })
    return actions[action](payload, signal)
  }
}

/** Create the Node-style webServer handler with DSH owner authentication. */
export function createRpcHandler({ ctx, library, ai, store, github, updates, shares, logger = null }) {
  const dispatch = createDispatcher({ ctx, library, ai, store, github, updates, shares })
  return async function handler(req, res, peer) {
    res.setHeader('cache-control', 'no-store')
    if (req.method !== 'POST') {
      reply(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' } }, { allow: 'POST' })
      return
    }
    if (peer?.principal?.kind !== 'owner') {
      reply(res, 403, { ok: false, error: { code: 'OWNER_REQUIRED', message: 'Owner access is required.' } })
      return
    }
    const contentType = String(req.headers['content-type'] ?? '').toLowerCase()
    if (!contentType.startsWith('application/json')) {
      reply(res, 415, { ok: false, error: { code: 'JSON_REQUIRED', message: 'Use application/json.' } })
      return
    }
    const origin = req.headers.origin
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) throw new Error('origin mismatch')
      } catch {
        reply(res, 403, { ok: false, error: { code: 'ORIGIN_MISMATCH', message: 'Cross-origin requests are not allowed.' } })
        return
      }
    }
    if (String(req.headers['sec-fetch-site'] ?? '').toLowerCase() === 'cross-site') {
      reply(res, 403, { ok: false, error: { code: 'CROSS_SITE_BLOCKED', message: 'Cross-site requests are not allowed.' } })
      return
    }
    const controller = new AbortController()
    const onClose = () => { if (!res.writableEnded) controller.abort(new Error('client disconnected')) }
    res.on('close', onClose)
    try {
      const text = await readBody(req)
      let input
      try { input = JSON.parse(text) } catch { throw new AppError('JSON_INVALID', 'Request body is not valid JSON.', { status: 400 }) }
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('INVALID_PAYLOAD', 'Expected a JSON object.', { status: 400 })
      const value = await dispatch(input.action, input.payload ?? {}, controller.signal)
      controller.signal.throwIfAborted()
      reply(res, 200, { ok: true, data: value })
    } catch (error) {
      if (controller.signal.aborted && !res.writableEnded) return
      const normalized = asAppError(error)
      if (normalized.status >= 500 && logger?.warn) {
        try { logger.warn('[skill-foundry] %s: %s', normalized.code, normalized.message) } catch {}
      }
      reply(res, normalized.status, { ok: false, error: { code: normalized.code, message: normalized.message, ...(normalized.details !== undefined ? { details: normalized.details } : {}) } })
    } finally {
      res.off('close', onClose)
    }
  }
}

export function createHealthResource() {
  return async function health() {
    return new Response(JSON.stringify({ ok: true, plugin: 'dsh-skill-foundry', version: PLUGIN_VERSION }), {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    })
  }
}
