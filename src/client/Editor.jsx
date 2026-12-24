import { useEffect, useMemo, useRef, useState } from 'react'
import { composeSkillMarkdown, extraFrontmatter, parseSkillMarkdown, pickFields } from '../host/frontmatter.js'
import { errorText, rpc } from './api.js'
import { Icon } from './icons.jsx'
import { Markdown } from './markdown.jsx'
import { Button, IssueList, Modal, Notice, Spinner } from './primitives.jsx'

function metaToRows(metadata) {
  if (!metadata || typeof metadata !== 'object') return []
  return Object.entries(metadata).map(([key, value]) => ({
    key,
    value: typeof value === 'string' ? value : JSON.stringify(value),
    originalKey: key,
    originalText: typeof value === 'string' ? value : JSON.stringify(value),
    originalValue: value,
    originalType: typeof value,
  }))
}

function rowsToMeta(rows) {
  const out = {}
  for (const row of rows) {
    const key = row.key.trim()
    if (!key) continue
    const untouched = row.originalType !== undefined && row.originalType !== 'string'
      && row.key === row.originalKey && row.value === row.originalText
    out[key] = untouched ? row.originalValue : row.value
  }
  return out
}

function initialFrom(detail, template) {
  if (detail) {
    return {
      fields: {
        name: detail.fields?.name ?? detail.name ?? '',
        description: detail.fields?.description ?? detail.description ?? '',
        license: detail.fields?.license ?? '',
        compatibility: detail.fields?.compatibility ?? '',
        allowedTools: detail.fields?.allowedTools ?? '',
        metadata: detail.fields?.metadata ?? {},
      },
      rows: metaToRows(detail.fields?.metadata),
      body: detail.body ?? '',
      extra: detail.extra ?? {},
    }
  }
  const parsed = parseSkillMarkdown(template ?? '')
  const data = parsed.ok ? parsed.data : {}
  const fields = pickFields(data)
  return { fields, rows: metaToRows(fields.metadata), body: parsed.ok ? parsed.body : (template ?? ''), extra: extraFrontmatter(data) }
}

function baselineOf(fields, rows, body) {
  return JSON.stringify({ fields: { ...fields, metadata: rowsToMeta(rows) }, rows, body })
}

export function Editor({ t, detail = null, template = '', onSaved, onBack, notify }) {
  const isNew = !detail
  const initial = useMemo(() => initialFrom(detail, template), [detail?.id])
  const [fields, setFields] = useState(initial.fields)
  const [rows, setRows] = useState(initial.rows)
  const [body, setBody] = useState(initial.body)
  const [baseline, setBaseline] = useState(() => baselineOf(initial.fields, initial.rows, initial.body))
  const [hash, setHash] = useState(detail?.contentHash ?? '')
  const [mode, setMode] = useState('write')
  const [validation, setValidation] = useState(detail?.validation ?? { errors: [], warnings: [], ok: true })
  const [checking, setChecking] = useState(false)
  const [busy, setBusy] = useState('')
  const [formError, setFormError] = useState('')
  const [pendingWarnings, setPendingWarnings] = useState(null)
  const [conflict, setConflict] = useState(null)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const timerRef = useRef(null)
  const abortRef = useRef(null)

  const fieldsWithMeta = useMemo(() => ({ ...fields, metadata: rowsToMeta(rows) }), [fields, rows])
  const composed = useMemo(() => composeSkillMarkdown(fieldsWithMeta, body, initial.extra), [fieldsWithMeta, body, initial.extra])
  const dirty = baselineOf(fields, rows, body) !== baseline
  const state = detail?.state ?? 'new'
  const isDraft = state === 'draft'
  const isActive = state === 'active'
  const descLength = Array.from(fields.description ?? '').length
  const bodyLines = body.split(/\r?\n/).length
  const validationFresh = !checking && !validation?.stale && !validation?.unavailable

  const setField = (key, value) => { setFields((old) => ({ ...old, [key]: value })); setFormError('') }

  useEffect(() => {
    clearTimeout(timerRef.current)
    abortRef.current?.abort?.()
    setChecking(true)
    setValidation((old) => ({ ...old, stale: true }))
    timerRef.current = setTimeout(async () => {
      const controller = new AbortController()
      abortRef.current = controller
      setChecking(true)
      try {
        const report = await rpc('skill.validate', {
          content: composed,
          files: detail?.files?.filter((file) => file.path !== 'SKILL.md') ?? [],
        }, controller.signal)
        setValidation({ ...report, stale: false, unavailable: false })
      } catch (error) {
        if (error?.name !== 'AbortError') setValidation({ errors: [], warnings: [], ok: false, unavailable: true, stale: false })
      } finally {
        if (abortRef.current === controller) setChecking(false)
      }
    }, 520)
    return () => clearTimeout(timerRef.current)
  }, [composed])

  const leave = () => {
    if (dirty) setLeaveOpen(true)
    else onBack()
  }

  const requestLeaveConfirm = () => {
    setLeaveOpen(false)
    onBack()
  }

  const handleError = (error) => {
    if (error?.code === 'WARNINGS_NEED_ACK') return { warnings: error.details?.issues ?? [] }
    if (error?.code === 'VALIDATION_FAILED') {
      const issues = error.details?.issues ?? []
      setValidation((old) => ({ ...(old || {}), errors: issues, ok: false }))
      setFormError(t('error.VALIDATION_FAILED'))
      return { failed: true }
    }
    setFormError(errorText(t, error))
    notify?.('error', errorText(t, error))
    return { failed: true }
  }

  const saveDraft = async () => {
    if (busy) return
    setBusy('draft')
    setFormError('')
    try {
      let record
      if (isNew) {
        record = await rpc('draft.create', { content: composed })
      } else {
        record = await rpc('draft.save', { id: detail.id, content: composed, expectedHash: hash })
      }
      setHash(record.contentHash)
      const nextBaseline = baselineOf(record.fields ?? fieldsWithMeta, metaToRows(record.fields?.metadata), record.body ?? body)
      setBaseline(nextBaseline)
      notify?.('success', t('editor.savedDraft'))
      onSaved?.(record, { messageKey: 'editor.savedDraft', exit: false })
    } catch (error) {
      handleError(error)
    } finally { setBusy('') }
  }

  const publishDraft = async ({ replace = false, acknowledgeWarnings = false } = {}) => {
    setBusy('publish')
    setFormError('')
    try {
      const saved = await rpc('draft.save', { id: detail.id, content: composed, expectedHash: hash })
      setHash(saved.contentHash)
      const savedBaseline = baselineOf(saved.fields ?? fieldsWithMeta, metaToRows(saved.fields?.metadata), saved.body ?? body)
      setBaseline(savedBaseline)
      setFields(saved.fields ?? fieldsWithMeta)
      setRows(metaToRows(saved.fields?.metadata))
      setBody(saved.body ?? body)
      await onSaved?.(saved, { messageKey: 'editor.savedDraft', exit: false, quiet: true })
      const published = await rpc('draft.publish', { id: detail.id, replace, acknowledgeWarnings })
      notify?.('success', t('publish.done'))
      onSaved?.(published, { messageKey: 'publish.done', exit: true })
      return { ok: true }
    } catch (error) {
      if (error?.code === 'WARNINGS_NEED_ACK') {
        setPendingWarnings({ issues: error.details?.issues ?? [], action: () => publishDraft({ replace, acknowledgeWarnings: true }) })
        return { warnings: true }
      }
      if (error?.code === 'NAME_CONFLICT') {
        setConflict({ name: fields.name })
        return { conflict: true }
      }
      handleError(error)
      return { failed: true }
    } finally { setBusy('') }
  }

  const savePrimary = async ({ acknowledgeWarnings = false } = {}) => {
    if (busy) return
    if (isDraft) return publishDraft({ acknowledgeWarnings })
    setBusy('save')
    setFormError('')
    try {
      let record
      if (isNew) {
        record = await rpc('skill.create', { fields: fieldsWithMeta, body, extra: initial.extra, acknowledgeWarnings })
        notify?.('success', t('editor.created'))
        onSaved?.(record, { messageKey: 'editor.created', exit: true })
      } else if (isActive) {
        record = await rpc('skill.save', { id: detail.id, expectedHash: hash, fields: fieldsWithMeta, body, acknowledgeWarnings })
        notify?.('success', t('toast.saved'))
        onSaved?.(record, { messageKey: 'toast.saved', exit: true })
      }
      return { ok: true }
    } catch (error) {
      if (error?.code === 'WARNINGS_NEED_ACK') {
        setPendingWarnings({ issues: error.details?.issues ?? [], action: () => savePrimary({ acknowledgeWarnings: true }) })
        return { warnings: true }
      }
      handleError(error)
      return { failed: true }
    } finally { setBusy('') }
  }

  const publishAfterConflict = async () => {
    const name = conflict?.name
    setConflict(null)
    if (!name) return
    const result = await publishDraft({ replace: true, acknowledgeWarnings: false })
    if (result?.ok) return
  }

  const saveRef = useRef(null)
  saveRef.current = isActive || isNew ? savePrimary : saveDraft
  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        if (pendingWarnings || conflict || leaveOpen) return
        event.preventDefault()
        saveRef.current?.()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pendingWarnings, conflict, leaveOpen])

  const addMetaRow = () => setRows((old) => [...old, { key: '', value: '' }])
  const updateRow = (index, key, value) => setRows((old) => old.map((row, i) => i === index ? { ...row, [key]: value } : row))
  const removeRow = (index) => setRows((old) => old.filter((_, i) => i !== index))

  const title = isNew ? t('editor.newTitle') : isDraft ? t('editor.editDraft') : t('editor.editTitle', { name: detail.name })
  const hint = isNew ? t('editor.newHint') : isDraft ? t('editor.draftHint') : t('editor.activeHint')

  return (
    <div className="sf-editor">
      <div className="sf-editor-top">
        <div className="sf-editor-top-lead">
          <Button variant="ghost" size="sm" icon="arrowLeft" onClick={leave}>{t('editor.back')}</Button>
          <div>
            <h2>{title}</h2>
            <p>{hint}</p>
          </div>
        </div>
        <div className="sf-editor-actions">
          {isNew || isDraft ? <Button icon="file" onClick={saveDraft} busy={busy === 'draft'} disabled={Boolean(busy)}>{t('editor.saveDraft')}</Button> : null}
          <Button variant="primary" icon={isDraft || isNew ? 'sparkles' : 'check'} onClick={() => savePrimary()} busy={busy === 'save' || busy === 'publish'} disabled={Boolean(busy) || (isActive && !dirty)}>
            {isActive ? t('editor.saveActive') : isDraft ? t('editor.publish') : t('editor.saveAndEnable')}
          </Button>
        </div>
      </div>
      {formError ? <Notice tone="error" icon="alert">{formError}</Notice> : null}
      <div className="sf-editor-grid">
        <aside className="sf-editor-side">
          <div className="sf-editor-side-head">
            <h3>{t('editor.metadata')}</h3>
            <span className={`sf-live-check ${!validationFresh ? (validation?.unavailable ? 'is-error' : 'is-muted') : validation?.errors?.length ? 'is-error' : validation?.warnings?.length ? 'is-warn' : 'is-ok'}`}>
              {!validationFresh ? (validation?.unavailable && !checking ? <Icon name="alert" size={14}/> : <Spinner size={12}/>) : <Icon name={validation?.errors?.length ? 'alert' : validation?.warnings?.length ? 'info' : 'checkCircle'} size={14}/>}
              {checking || validation?.stale ? t('editor.validating') : validation?.unavailable ? t('editor.validationUnavailable') : validation?.errors?.length ? t('detail.errors', { n: validation.errors.length }) : validation?.warnings?.length ? t('detail.warnings', { n: validation.warnings.length }) : t('detail.healthGood')}
            </span>
          </div>
          <label className="sf-field">
            <span>{t('editor.name')}</span>
            <input value={fields.name} onChange={(e) => setField('name', e.target.value)} placeholder="my-skill" spellCheck="false" autoCapitalize="none" />
            <small>{t('editor.nameHint')}</small>
          </label>
          <label className="sf-field">
            <span>{t('editor.description')}</span>
            <textarea rows={5} value={fields.description} onChange={(e) => setField('description', e.target.value)} placeholder={t('editor.descPlaceholder')} />
            <small className={descLength > 1024 ? 'is-error' : descLength > 500 ? 'is-warn' : ''}>{t('editor.descHint', { n: descLength })}</small>
          </label>
          <div className="sf-field-row">
            <label className="sf-field">
              <span>{t('editor.license')}</span>
              <input value={fields.license} onChange={(e) => setField('license', e.target.value)} placeholder="MIT" />
            </label>
            <label className="sf-field">
              <span>{t('editor.allowedTools')}</span>
              <input value={fields.allowedTools} onChange={(e) => setField('allowedTools', e.target.value)} placeholder="Read, Write" />
            </label>
          </div>
          <label className="sf-field">
            <span>{t('editor.compatibility')}</span>
            <input value={fields.compatibility} onChange={(e) => setField('compatibility', e.target.value)} placeholder="DSH 0.3.x" />
          </label>
          <div className="sf-meta-editor">
            <div className="sf-meta-editor-head">
              <span>{t('detail.metaMap')}</span>
              <button type="button" className="sf-link-btn" onClick={addMetaRow}><Icon name="plus" size={14}/>{t('editor.addMeta')}</button>
            </div>
            {rows.length === 0 ? <div className="sf-meta-empty">{t('detail.noMetadata')}</div> : rows.map((row, index) => (
              <div className="sf-meta-row" key={index}>
                <input aria-label={t('editor.metadataKey')} placeholder={t('editor.metadataKey')} value={row.key} onChange={(e) => updateRow(index, 'key', e.target.value)} />
                <input aria-label={t('editor.metadataValue')} placeholder={t('editor.metadataValue')} value={row.value} onChange={(e) => updateRow(index, 'value', e.target.value)} />
                <IconButtonMini label={t('editor.removeMeta')} onClick={() => removeRow(index)} />
              </div>
            ))}
          </div>
          <div className="sf-editor-validation">
            {!validationFresh ? <div className={`sf-editor-ok ${validation?.unavailable ? 'is-error' : 'is-muted'}`}><Icon name={validation?.unavailable ? 'alert' : 'info'} size={16}/>{validation?.unavailable ? t('editor.validationUnavailable') : t('editor.validating')}</div> : validation?.errors?.length || validation?.warnings?.length ? <IssueList issues={[...(validation.errors ?? []), ...(validation.warnings ?? [])]} t={t} compact/> : <div className="sf-editor-ok"><Icon name="shield" size={16}/>{t('detail.healthGood')}</div>}
            {isDraft || isNew ? <p className="sf-fineprint">{t('detail.draftAdvisory')}</p> : null}
          </div>
        </aside>
        <section className="sf-editor-main">
          <div className="sf-editor-main-head">
            <div>
              <h3>{t('editor.content')}</h3>
              <span>{t('editor.lines', { n: bodyLines })}</span>
            </div>
            <div className="sf-segment" role="tablist">
              <button type="button" role="tab" aria-selected={mode === 'write'} className={mode === 'write' ? 'is-active' : ''} onClick={() => setMode('write')}>{t('editor.editTab')}</button>
              <button type="button" role="tab" aria-selected={mode === 'preview'} className={mode === 'preview' ? 'is-active' : ''} onClick={() => setMode('preview')}>{t('editor.previewTab')}</button>
            </div>
          </div>
          {mode === 'write' ? (
            <textarea className="sf-body-editor" aria-label={t('editor.content')} value={body} onChange={(e) => setBody(e.target.value)} placeholder={t('editor.bodyPlaceholder')} spellCheck="false" />
          ) : (
            <div className="sf-body-preview"><Markdown source={body}/></div>
          )}
          <p className="sf-fineprint sf-editor-footnote"><Icon name="info" size={14}/>{t('editor.noAttachments')}</p>
        </section>
      </div>
      {pendingWarnings ? (
        <Modal title={t('editor.warningsTitle')} onClose={() => setPendingWarnings(null)} width="620px" footer={<><Button onClick={() => setPendingWarnings(null)}>{t('cancel')}</Button><Button variant="primary" onClick={() => { const action = pendingWarnings.action; setPendingWarnings(null); action() }}>{isDraft ? t('editor.confirmPublish') : t('editor.confirmSave')}</Button></>}>
          <p>{t('editor.warningsBody')}</p>
          <IssueList issues={pendingWarnings.issues} t={t}/>
        </Modal>
      ) : null}
      {conflict ? (
        <Modal title={t('publish.conflictTitle')} onClose={() => setConflict(null)} width="560px" footer={<><Button onClick={() => setConflict(null)}>{t('publish.rename')}</Button><Button variant="danger" onClick={publishAfterConflict}>{t('publish.replace')}</Button></>}>
          <p>{t('publish.conflictBody', { name: conflict.name })}</p>
        </Modal>
      ) : null}
      {leaveOpen ? (
        <Modal title={t('editor.unsaved')} onClose={() => setLeaveOpen(false)} width="460px" footer={<><Button onClick={() => setLeaveOpen(false)}>{t('cancel')}</Button><Button variant="danger" onClick={requestLeaveConfirm}>{t('editor.back')}</Button></>}>
          <p>{t('editor.unsaved')}</p>
        </Modal>
      ) : null}
    </div>
  )
}

function IconButtonMini({ label, onClick }) {
  return <button type="button" className="sf-icon-btn sf-icon-btn-ghost sf-icon-btn-xs" aria-label={label} title={label} onClick={onClick}><Icon name="x" size={14}/></button>
}
