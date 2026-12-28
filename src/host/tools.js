import { AppError } from './errors.js'
import { composeSkillMarkdown, parseSkillMarkdown, pickFields } from './frontmatter.js'
import { templateFor } from './template.js'
import { redactDeep, redactSecrets, validateSkill } from './validation.js'

const APPROVE = '确认 / Confirm'
const REJECT = '取消 / Cancel'

const objectOutput = { type: 'object', additionalProperties: true }

function jsonRender(_args, value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

function toolError(error) {
  if (error instanceof AppError) {
    return new Error(`${error.code}: ${error.message}${error.details?.issues ? `\n${JSON.stringify(error.details.issues)}` : ''}`)
  }
  return error instanceof Error ? error : new Error(String(error))
}

function requireString(args, key, { allowEmpty = false } = {}) {
  if (typeof args?.[key] !== 'string' || (!allowEmpty && args[key].trim() === '')) throw new AppError('INVALID_ARGUMENT', `${key} must be a non-empty string.`, { status: 422 })
  return args[key]
}

function summarize(detail) {
  return {
    id: detail.id,
    state: detail.state,
    readOnly: detail.readOnly,
    name: redactSecrets(detail.name ?? ''),
    description: redactSecrets(detail.description ?? ''),
    tags: (detail.tags ?? []).map((tag) => redactSecrets(String(tag))),
    favorite: detail.favorite,
    validation: redactDeep({
      ok: detail.validation.ok,
      errors: detail.validation.errors,
      warnings: detail.validation.warnings,
    }),
    files: detail.files?.map((file) => ({ path: redactSecrets(file.path ?? ''), size: file.size, kind: file.kind })),
  }
}

async function confirmAction(ctx, exec, { titleEn, titleZh, detailEn, detailZh }) {
  const questions = ctx.get?.('userQuestions')
  if (!questions?.ask) throw new AppError('CONFIRMATION_UNAVAILABLE', 'No user confirmation service is available; no changes were made.', { status: 503 })
  if (!exec?.agent) throw new AppError('CONFIRMATION_UNAVAILABLE', 'This action needs direct confirmation from the user in an active conversation. No changes were made.', { status: 403 })
  const id = 'skill-foundry-confirm'
  let result
  try {
    result = await questions.ask({
      agent: exec.agent,
      signal: exec.signal,
      questions: [{
        id,
        header: 'Skill Foundry',
        question: titleEn,
        detail: detailEn,
        options: [
          { label: APPROVE, description: 'Apply exactly this Skill Foundry change.' },
          { label: REJECT, description: 'Leave the library unchanged.' },
        ],
        intent: {
          kind: 'approval',
          approve: APPROVE,
          reject: REJECT,
          display: {
            question: { en: titleEn, zh: titleZh },
            detail: { en: detailEn, zh: detailZh },
          },
        },
      }],
    })
  } catch (error) {
    if (exec?.signal?.aborted) throw new AppError('AI_ABORTED', 'The action was cancelled.', { status: 499 })
    throw new AppError('CONFIRMATION_UNAVAILABLE', 'This action requires a direct confirmation from the user in the parent conversation. No changes were made.', { status: 403, details: { cause: error?.code ?? undefined } })
  }
  exec?.signal?.throwIfAborted?.()
  const answer = result?.answers?.find((item) => item.id === id)
  if (!answer || answer.custom?.trim() || answer.selected?.length !== 1 || answer.selected[0] !== APPROVE) {
    throw new AppError('USER_DECLINED', 'The user did not approve this action. Nothing was changed.', { status: 403 })
  }
}

function statusLines(detail) {
  const warnings = detail.validation?.warnings ?? []
  const errors = detail.validation?.errors ?? []
  return [
    `Skill: ${detail.name}`,
    `State: ${detail.state}`,
    `Files: ${detail.fileCount ?? detail.files?.length ?? 0}`,
    `Blocking errors: ${errors.length}`,
    `Warnings: ${warnings.length}`,
    ...warnings.slice(0, 12).map((item) => `  - ${item.code}${item.path ? ` (${item.path})` : ''}${item.target ? ` → ${item.target}` : ''}`),
  ].join('\n')
}

/** Register the AI-facing tool surface on ctx.tools. */
export function registerTools(ctx, library, ai) {
  const disposers = []
  const register = (definition) => {
    const dispose = ctx.tools.register(definition)
    disposers.push(dispose)
  }

  register({
    name: 'skill_foundry_template',
    description: 'Get the canonical Agent Skills SKILL.md template and authoring guide. Use this before creating a skill or when the user asks how to write a portable skill. Read-only.',
    parameters: {
      type: 'object',
      properties: { locale: { type: 'string', description: 'Guide language: en or zh. The template itself stays English.' } },
      additionalProperties: false,
    },
    output: { schema: objectOutput, render: (_args, value) => [{ type: 'text', text: `${value.template}\n\n---\n\n${value.guide}` }] },
    async execute(args = {}) {
      return templateFor(args.locale ?? 'en')
    },
  })

  register({
    name: 'skill_foundry_list',
    description: 'List skills known to Skill Foundry: active, disabled, drafts, and read-only skills from other DSH sources. Returns metadata and validation counts, not full bodies. Use skill_foundry_read for one skill.',
    parameters: {
      type: 'object',
      properties: {
        state: { type: 'string', enum: ['all', 'active', 'disabled', 'draft', 'readonly', 'trash'], description: 'Filter by state. Defaults to all non-trash skills.' },
        tag: { type: 'string', description: 'Only skills carrying this tag.' },
        query: { type: 'string', description: 'Case-insensitive match against name, description, and tags.' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Maximum rows to return (default 60).' },
      },
      additionalProperties: false,
    },
    output: { schema: objectOutput, render: jsonRender },
    async execute(args = {}) {
      const listing = await library.list()
      let rows = args.state === 'trash' ? listing.trash : (args.state && args.state !== 'all' ? listing.skills.filter((item) => item.state === args.state) : listing.skills)
      if (args.tag) rows = rows.filter((item) => item.tags.includes(String(args.tag).toLowerCase()))
      if (args.query) {
        const needle = String(args.query).toLowerCase()
        rows = rows.filter((item) => `${item.name}\n${item.description}\n${item.tags.join(' ')}`.toLowerCase().includes(needle))
      }
      const limit = Math.min(200, Math.max(1, Number.isFinite(args.limit) ? Math.trunc(args.limit) : 60))
      return {
        total: rows.length,
        shown: Math.min(rows.length, limit),
        counts: listing.counts,
        skills: rows.slice(0, limit).map((item) => ({
          id: item.id, state: item.state, readOnly: item.readOnly, name: redactSecrets(item.name ?? ''), description: redactSecrets(item.description ?? ''),
          tags: (item.tags ?? []).map((tag) => redactSecrets(String(tag))), favorite: item.favorite, errorCount: item.validation.errorCount, warningCount: item.validation.warningCount,
        })),
      }
    },
  })

  register({
    name: 'skill_foundry_search',
    description: 'Search Skill Foundry skill names, descriptions, tags, and SKILL.md bodies. Returns matching skills with a short excerpt. Read-only.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words or phrase to find.' },
        state: { type: 'string', enum: ['all', 'active', 'disabled', 'draft', 'readonly', 'trash'] },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: ['query'],
      additionalProperties: false,
    },
    output: { schema: objectOutput, render: jsonRender },
    async execute(args = {}) {
      const query = requireString(args, 'query').trim().toLowerCase()
      const listing = await library.list()
      let rows = args.state === 'trash' ? listing.trash : (args.state && args.state !== 'all' ? listing.skills.filter((item) => item.state === args.state) : listing.skills)
      const limit = Math.min(50, Math.max(1, Number.isFinite(args.limit) ? Math.trunc(args.limit) : 20))
      const matches = []
      for (const row of rows) {
        let detail
        try { detail = await library.get(row.id) } catch { continue }
        const safeContent = redactSecrets(detail.content ?? '')
        const safeDescription = redactSecrets(detail.description ?? '')
        const safeName = redactSecrets(detail.name ?? '')
        const safeTags = (detail.tags ?? []).map((tag) => redactSecrets(String(tag)))
        const haystack = `${safeName}\n${safeDescription}\n${safeTags.join(' ')}\n${safeContent}`.toLowerCase()
        const index = haystack.indexOf(query)
        if (index < 0) continue
        const sourceIndex = safeContent.toLowerCase().indexOf(query)
        const excerpt = sourceIndex >= 0 ? safeContent.slice(Math.max(0, sourceIndex - 100), sourceIndex + query.length + 180) : safeDescription.slice(0, 260)
        matches.push({ id: row.id, state: row.state, readOnly: row.readOnly, name: safeName, description: safeDescription, excerpt })
        if (matches.length >= limit) break
      }
      return { query: args.query, totalShown: matches.length, matches }
    },
  })

  register({
    name: 'skill_foundry_read',
    description: 'Read one skill by id or exact name: full SKILL.md, editable metadata, file list, tags, and deterministic validation results. Read-only. For read-only DSH sources this also returns the source metadata.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Skill id from skill_foundry_list/search.' },
        name: { type: 'string', description: 'Exact skill name, if the id is unknown.' },
      },
      additionalProperties: false,
    },
    output: { schema: objectOutput, render: (_args, value) => [{ type: 'text', text: `${value.content}\n\n---\n${JSON.stringify({ id: value.id, state: value.state, readOnly: value.readOnly, fields: value.fields, tags: value.tags, files: value.files, validation: value.validation }, null, 2)}` }] },
    async execute(args = {}) {
      let detail
      if (typeof args.id === 'string' && args.id) detail = await library.get(args.id)
      else if (typeof args.name === 'string' && args.name) {
        const listing = await library.list()
        const matches = listing.skills.filter((item) => item.name === args.name).sort((a, b) => {
          const order = { active: 0, draft: 1, disabled: 2, readonly: 3 }
          return order[a.state] - order[b.state]
        })
        if (!matches[0]) throw new AppError('SKILL_NOT_FOUND', `No skill named ${args.name}.`, { status: 404 })
        detail = await library.get(matches[0].id)
      } else throw new AppError('INVALID_ARGUMENT', 'Provide id or name.', { status: 422 })
      return {
        ...summarize(detail),
        content: redactSecrets(detail.content ?? ''),
        body: redactSecrets(detail.body ?? ''),
        fields: redactDeep(detail.fields ?? {}),
        extra: redactDeep(detail.extra ?? {}),
        provider: redactSecrets(detail.provider ?? ''),
        dshSource: redactSecrets(detail.dshSource ?? ''),
        invocation: detail.invocation,
      }
    },
  })

  register({
    name: 'skill_foundry_validate',
    description: 'Run deterministic checks on a saved skill (by id) or on proposed text/fields. Returns errors and warnings. Does not execute anything, change files, or prove content is safe.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Saved skill or draft id to validate.' },
        content: { type: 'string', description: 'Full SKILL.md text to validate instead of a saved skill.' },
        fields: { type: 'object', additionalProperties: true, description: 'Alternative to content: metadata fields.' },
        body: { type: 'string', description: 'Alternative to content: Markdown body.' },
      },
      additionalProperties: false,
    },
    output: { schema: objectOutput, render: jsonRender },
    async execute(args = {}) {
      if (typeof args.id === 'string' && args.id) {
        const detail = await library.get(args.id)
        return { id: detail.id, name: redactSecrets(detail.name ?? ''), state: detail.state, ...redactDeep(detail.validation) }
      }
      let content = args.content
      if (typeof content !== 'string') content = composeSkillMarkdown(args.fields ?? {}, args.body ?? '')
      const report = validateSkill({ content, files: [{ path: 'SKILL.md', size: Buffer.byteLength(content, 'utf8') }], dirName: parseSkillMarkdown(content).data?.name })
      return report
    },
  })

  register({
    name: 'skill_foundry_review',
    description: 'Ask the user-configured DSH model for an advisory content review of a saved skill/draft or proposed text. Read-only; consumes the configured model quota. Never publishes, edits, or guarantees safety.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        content: { type: 'string' },
        include: { type: 'array', items: { type: 'string' }, description: 'Optional extra text file paths from the saved skill to include; binary and secret-like files are skipped.' },
        locale: { type: 'string', description: 'en or zh for the report.' },
      },
      additionalProperties: false,
    },
    output: { schema: objectOutput, render: (_args, value) => [{ type: 'text', text: `${value.report}\n\n---\nModel: ${value.model.label}\nContext: ${JSON.stringify(value.context)}` }] },
    async execute(args = {}, exec) {
      return ai.review({ ...args, signal: exec?.signal })
    },
  })

  register({
    name: 'skill_foundry_create_draft',
    description: 'Create a new isolated skill DRAFT from standard fields or full SKILL.md content. Drafts are not visible to the model or / commands until a human publishes them. Start with skill_foundry_template.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Kebab-case skill name (<=64 chars).' },
        description: { type: 'string', description: 'What it does and when to trigger it (<=1024 chars).' },
        body: { type: 'string', description: 'Markdown instructions for the skill.' },
        content: { type: 'string', description: 'Optional full SKILL.md text; overrides name/description/body.' },
        license: { type: 'string' },
        compatibility: { type: 'string' },
        metadata: { type: 'object', additionalProperties: true },
      },
      additionalProperties: false,
    },
    output: { schema: objectOutput, render: jsonRender },
    async execute(args = {}) {
      try {
        let input
        if (typeof args.content === 'string' && args.content.trim()) input = { content: args.content }
        else {
          requireString(args, 'name')
          requireString(args, 'description')
          const fields = { name: args.name, description: args.description, license: args.license, compatibility: args.compatibility, metadata: args.metadata }
          input = { fields, body: args.body ?? '' }
        }
        const detail = await library.createDraft(input, { origin: 'ai' })
        return summarize(detail)
      } catch (error) { throw toolError(error) }
    },
  })

  register({
    name: 'skill_foundry_update_draft',
    description: 'Edit an existing DRAFT only. Pass content or fields/body. Published, disabled, trash, and read-only skills cannot be changed by this tool. Editing a draft never changes the live skill.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Draft id.' },
        content: { type: 'string', description: 'Complete replacement SKILL.md with valid YAML frontmatter.' },
        fields: { type: 'object', additionalProperties: true, description: 'Partial metadata changes.' },
        body: { type: 'string', description: 'Replacement Markdown body.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    output: { schema: objectOutput, render: jsonRender },
    async execute(args = {}) {
      try {
        requireString(args, 'id')
        const raw = await library.get(args.id)
        if (raw.state !== 'draft') throw new AppError('NOT_DRAFT', 'Only a draft can be edited by AI. Copy or create a draft instead.', { status: 409 })
        if (typeof args.content === 'string') {
          const parsed = parseSkillMarkdown(args.content)
          if (!parsed.ok) throw new AppError('VALIDATION_FAILED', 'The replacement SKILL.md has invalid or missing frontmatter.', { status: 422, details: { issues: [{ severity: 'error', code: parsed.error }] } })
          const result = await library.saveDraft(args.id, { content: args.content, expectedHash: raw.contentHash })
          return summarize(result)
        }
        const result = await library.saveDraft(args.id, { fields: args.fields, body: args.body, expectedHash: raw.contentHash })
        return summarize(result)
      } catch (error) { throw toolError(error) }
    },
  })

  register({
    name: 'skill_foundry_request_publish',
    description: 'Request publication of a DRAFT into the live DSH library. Requires an explicit human confirmation in the conversation; if denied or no human answerer is available, nothing changes. This is the only tool that can make a draft live.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Draft id.' },
        replace: { type: 'boolean', description: 'Replace a same-name enabled/disabled skill (it is moved to the recycle bin first). Requires the same human confirmation.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    output: { schema: objectOutput, render: jsonRender },
    async execute(args = {}, exec) {
      try {
        requireString(args, 'id')
        const before = await library.get(args.id)
        const beforePackageHash = await library.getPackageHash(args.id)
        if (before.state !== 'draft') throw new AppError('NOT_DRAFT', 'Only a draft can be published.', { status: 409 })
        if (before.validation.errors.length > 0) {
          throw new AppError('VALIDATION_FAILED', 'The draft has blocking validation errors.', { status: 422, details: { issues: before.validation.errors } })
        }
        const conflict = await library.findConflictByName(before.name)
        if (conflict && !args.replace) throw new AppError('NAME_CONFLICT', 'A skill with this name already exists. Ask the user whether to replace it or rename the draft.', { status: 409, details: { name: before.name } })
        const warningText = before.validation.warnings.length ? `\nWarnings to acknowledge:\n${before.validation.warnings.map((item) => `- ${item.code}${item.path ? ` (${item.path})` : ''}${item.target ? ` → ${item.target}` : ''}`).join('\n')}` : ''
        const detailEn = `Publish "${before.name}" from draft to the live DSH skill library${conflict ? `, replacing the existing "${before.name}" (moved to the recycle bin)` : ''}.\n${statusLines(before)}${warningText}\nAfter publishing, DSH may offer this skill to the model at its next step.`
        const detailZh = `把草稿“${before.name}”发布到 DSH 正式技能库${conflict ? `，替换同名技能“${before.name}”（旧技能移入回收站）` : ''}。\n文件数：${before.fileCount}；阻断错误：0；警告：${before.validation.warnings.length}。\n发布后，DSH 可能在下一次模型步骤向 AI 提供这个技能。`
        await confirmAction(ctx, exec, {
          titleEn: `Publish skill "${before.name}"?`,
          titleZh: `发布技能“${before.name}”？`,
          detailEn, detailZh,
        })
        const after = await library.get(args.id)
        const afterPackageHash = await library.getPackageHash(args.id)
        if (after.state !== 'draft' || after.contentHash !== before.contentHash || afterPackageHash !== beforePackageHash) {
          throw new AppError('CHANGED_DURING_CONFIRMATION', 'The draft changed during confirmation. Nothing was published; review it again.', { status: 409 })
        }
        const result = await library.publishDraft(args.id, {
          replace: Boolean(args.replace) && Boolean(conflict),
          acknowledgeWarnings: true,
          expectedContentHash: before.contentHash,
          expectedPackageHash: beforePackageHash,
          expectedReplaceUid: conflict ?? undefined,
        })
        return { ok: true, id: result.id, name: result.name, state: result.state, message: 'Published with human confirmation. DSH can expose it to the model from the next model step.' }
      } catch (error) { throw toolError(error) }
    },
  })

  register({
    name: 'skill_foundry_set_enabled',
    description: 'Request enabling or disabling a published skill. Requires explicit human confirmation; nothing changes if denied or no human answerer is available. Disabling moves the skill out of DSH discovery without editing its files.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Enabled or disabled published skill id.' },
        enabled: { type: 'boolean', description: 'true to enable, false to disable.' },
      },
      required: ['id', 'enabled'],
      additionalProperties: false,
    },
    output: { schema: objectOutput, render: jsonRender },
    async execute(args = {}, exec) {
      try {
        requireString(args, 'id')
        if (typeof args.enabled !== 'boolean') throw new AppError('INVALID_ARGUMENT', 'enabled must be a boolean.', { status: 422 })
        const before = await library.get(args.id)
        if (args.enabled && before.state !== 'disabled') throw new AppError('NOT_DISABLED', 'Only a disabled skill can be enabled.', { status: 409 })
        if (!args.enabled && before.state !== 'active') throw new AppError('NOT_ACTIVE', 'Only an enabled skill can be disabled.', { status: 409 })
        if (args.enabled && before.validation.errors.length > 0) throw new AppError('VALIDATION_FAILED', 'Fix blocking validation errors before enabling.', { status: 422, details: { issues: before.validation.errors } })
        const titleEn = args.enabled ? `Enable skill "${before.name}"?` : `Disable skill "${before.name}"?`
        const titleZh = args.enabled ? `启用技能“${before.name}”？` : `停用技能“${before.name}”？`
        const detailEn = args.enabled
          ? `Move "${before.name}" back into the native DSH user skill library so the model and / commands can use it again.\n${statusLines(before)}`
          : `Move "${before.name}" out of DSH discovery into Skill Foundry's disabled area. Its files are not edited. AI and / manual invocation will not see it; it can be enabled again.\n${statusLines(before)}`
        const detailZh = args.enabled
          ? `把“${before.name}”移回 DSH 原生用户技能库，让模型和 / 手动入口可以再次使用它。警告：${before.validation.warnings.length} 项。`
          : `把“${before.name}”移出 DSH 扫描目录，放进技能工坊的停用区。文件内容不改；AI 自动调用和 / 手动入口都不再显示，可以随时重新启用。`
        await confirmAction(ctx, exec, { titleEn, titleZh, detailEn, detailZh })
        const after = await library.get(args.id)
        if (after.state !== before.state || after.contentHash !== before.contentHash) throw new AppError('CHANGED_DURING_CONFIRMATION', 'The skill changed during confirmation. Nothing was changed; review it again.', { status: 409 })
        const result = args.enabled
          ? await library.enable(args.id, { acknowledgeWarnings: true, expectedContentHash: before.contentHash })
          : await library.disable(args.id, { expectedContentHash: before.contentHash })
        return { ok: true, id: result.id, name: result.name, state: result.state }
      } catch (error) { throw toolError(error) }
    },
  })

  register({
    name: 'skill_foundry_delete',
    description: 'Request moving a skill or draft to the recycle bin, or permanently deleting an item already in the recycle bin (permanent:true). Requires explicit human confirmation; denied or unavailable confirmation changes nothing.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        permanent: { type: 'boolean', description: 'Only valid for an item already in the recycle bin. Irreversible; removes its version history.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    output: { schema: objectOutput, render: jsonRender },
    async execute(args = {}, exec) {
      try {
        requireString(args, 'id')
        const before = await library.get(args.id)
        if (before.readOnly) throw new AppError('READ_ONLY', 'Read-only skills cannot be deleted by this tool.', { status: 403 })
        const permanent = Boolean(args.permanent)
        if (permanent && before.state !== 'trash') throw new AppError('NOT_TRASHED', 'Move the skill to the recycle bin before permanently deleting it.', { status: 409 })
        if (!permanent && before.state === 'trash') throw new AppError('ALREADY_TRASHED', 'This item is already in the recycle bin. permanent:true would erase it.', { status: 409 })
        const titleEn = permanent ? `Permanently delete "${before.name}"?` : `Move "${before.name}" to the recycle bin?`
        const titleZh = permanent ? `永久删除“${before.name}”？` : `把“${before.name}”移入回收站？`
        const detailEn = permanent
          ? `This permanently deletes the recycled item "${before.name}" and its version history. It cannot be undone.\n${statusLines(before)}`
          : `Move "${before.name}" (${before.state}) to Skill Foundry's recycle bin. It will no longer be visible to DSH or the model, but can be restored later.\n${statusLines(before)}`
        const detailZh = permanent
          ? `永久删除回收站中的“${before.name}”及其版本历史，无法撤销。`
          : `把“${before.name}”（${before.state}）移入技能工坊的回收站。DSH 与模型将看不到它，但之后可以恢复。`
        await confirmAction(ctx, exec, { titleEn, titleZh, detailEn, detailZh })
        const after = await library.get(args.id)
        if (after.state !== before.state || after.contentHash !== before.contentHash) throw new AppError('CHANGED_DURING_CONFIRMATION', 'The skill changed during confirmation. Nothing was deleted; review it again.', { status: 409 })
        const result = await library.deleteRecord(args.id, { permanent, expectedContentHash: before.contentHash })
        return { ok: true, ...result, message: permanent ? 'Permanently deleted with human confirmation.' : 'Moved to the recycle bin with human confirmation.' }
      } catch (error) { throw toolError(error) }
    },
  })

  return () => {
    for (const dispose of disposers.splice(0)) {
      try { dispose() } catch {}
    }
  }
}
