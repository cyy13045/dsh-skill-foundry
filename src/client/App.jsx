import { useEffect, useMemo, useRef, useState } from 'react'
import { downloadBase64, errorText, fileToBase64, formatDate, rpc } from './api.js'
import { AiDrawer } from './AiDrawer.jsx'
import { DescriptionBatchDialog, DescriptionDialog } from './DescriptionDialog.jsx'
import { GitHubImportDialog } from './GitHubImportDialog.jsx'
import { DetailView } from './Detail.jsx'
import { Editor } from './Editor.jsx'
import { FoundryGlyph, Icon } from './icons.jsx'
import { Markdown } from './markdown.jsx'
import { StoreView } from './StoreView.jsx'
import { UpdateDialog } from './UpdateDialog.jsx'
import { ShareImportDialog } from './ShareImportDialog.jsx'
import { Badge, Button, EmptyState, IconButton, IssueList, Modal, Notice, Spinner } from './primitives.jsx'
import { en, zh } from './i18n.js'

const FILTERS = ['all', 'active', 'draft', 'disabled', 'readonly', 'favorite', 'trash']
const FILTER_ICON = { all: 'layers', active: 'checkCircle', draft: 'edit', disabled: 'pause', readonly: 'lock', favorite: 'star', trash: 'trash' }

function originLabel(t, origin) {
  const key = `origin.${origin}`
  const value = t(key)
  return value === key ? origin : value
}

function RestoreDialog({ t, locale, preview, onClose, onApplied }) {
  const [decisions, setDecisions] = useState(() => Object.fromEntries(preview.conflicts.map((item) => [item.archiveUid, 'keep'])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const apply = async () => {
    if (busy) return
    setBusy(true); setError('')
    try {
      const result = await rpc('archive.applyRestore', { token: preview.token, decisions })
      onApplied?.(result)
    } catch (err) { setError(errorText(t, err)) } finally { setBusy(false) }
  }
  return (
    <Modal title={t('restore.title')} onClose={busy ? undefined : onClose} width="760px" className="sf-restore-modal" footer={<><Button onClick={onClose} disabled={busy}>{t('cancel')}</Button><Button variant="primary" icon="restore" busy={busy} onClick={apply}>{t('restore.apply')}</Button></>}>
      <p className="sf-modal-lede">{t('restore.summary', { date: formatDate(preview.exportedAt, locale), n: preview.items.length })}</p>
      {preview.conflicts.length ? <p>{t('restore.conflictHint')}</p> : null}
      <div className="sf-restore-list">
        {preview.items.map((item) => (
          <div className={`sf-restore-row ${item.conflict ? 'is-conflict' : ''}`} key={`${item.kind}-${item.archiveUid}`}>
            <div className="sf-restore-main">
              <strong>{item.name}</strong>
              <div className="sf-restore-sub">
                <Badge tone={item.state === 'active' ? 'success' : item.state === 'draft' ? 'accent' : item.state === 'disabled' ? 'neutral' : 'warn'}>{t(`state.${item.state}`)}</Badge>
                <span>{t('common.files', { n: item.fileCount })}</span>
                {item.downgraded ? <span className="is-warn"><Icon name="shield" size={12}/>{t('restore.downgraded')}</span> : null}
                {item.validation?.errorCount > 0 ? <span className="is-error">{t('row.errors', { n: item.validation.errorCount })}</span> : null}
                {item.validation?.warningCount > 0 ? <span className="is-warn">{t('row.warnings', { n: item.validation.warningCount })}</span> : null}
                {item.conflict ? <span className="is-warn"><Icon name="alert" size={12}/>{t('restore.conflict')}</span> : <span className="is-muted">{t('restore.clean')}</span>}
              </div>
            </div>
            {item.conflict ? (
              <select aria-label={`${item.name} — ${t('restore.conflict')}`} value={decisions[item.archiveUid] || 'keep'} onChange={(event) => setDecisions((old) => ({ ...old, [item.archiveUid]: event.target.value }))}>
                <option value="keep">{t('restore.keep')}</option>
                <option value="replace" disabled={!item.canReplace}>{t('restore.replace')}{item.canReplace ? '' : ` — ${t('restore.replaceBlocked')}`}</option>
                <option value="rename">{t('restore.rename', { name: `${item.name}-restored` })}</option>
              </select>
            ) : null}
          </div>
        ))}
      </div>
      <Notice tone="neutral" icon="shield">{t('restore.backupNote')}</Notice>
      {error ? <Notice tone="error" icon="alert">{error}</Notice> : null}
    </Modal>
  )
}

function TemplateDialog({ t, data, onClose }) {
  const [tab, setTab] = useState('template')
  const [copied, setCopied] = useState(false)
  const text = tab === 'template' ? data?.template ?? '' : data?.guide ?? ''
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1600) } catch {}
  }
  return (
    <Modal title={t('template.title')} onClose={onClose} width="860px" className="sf-template-modal">
      <div className="sf-template-top">
        <div className="sf-segment" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'template'} className={tab === 'template' ? 'is-active' : ''} onClick={() => setTab('template')}>{t('template.tabTemplate')}</button>
          <button type="button" role="tab" aria-selected={tab === 'guide'} className={tab === 'guide' ? 'is-active' : ''} onClick={() => setTab('guide')}>{t('template.tabGuide')}</button>
        </div>
        <Button size="sm" icon={copied ? 'check' : 'copy'} onClick={copy}>{copied ? t('template.copied') : t('template.copy')}</Button>
      </div>
      <p className="sf-fineprint">{t('template.note')}</p>
      {tab === 'template' ? <pre className="sf-template-code">{data?.template}</pre> : <div className="sf-template-guide"><Markdown source={data?.guide ?? ''}/></div>}
    </Modal>
  )
}

function TagDialog({ t, onClose, onSubmit, busy }) {
  const [value, setValue] = useState('')
  const submit = () => { const tag = value.trim().toLowerCase(); if (tag) onSubmit(tag) }
  return (
    <Modal title={t('tag.title')} onClose={busy ? undefined : onClose} width="480px" footer={<><Button onClick={onClose} disabled={busy}>{t('cancel')}</Button><Button variant="primary" icon="tag" busy={busy} disabled={!value.trim()} onClick={submit}>{t('tag.add')}</Button></>}>
      <p>{t('tag.body')}</p>
      <label className="sf-field">
        <span>{t('detail.tags')}</span>
        <input data-autofocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={t('tag.placeholder')} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); submit() } }}/>
      </label>
    </Modal>
  )
}

export function App(props) {
  const { t, getLocale, useMediaQuery, useTheme } = props
  const compact = typeof useMediaQuery === 'function' ? useMediaQuery('(max-width: 1020px)') : false
  const scheme = typeof useTheme === 'function' ? useTheme((snapshot) => snapshot?.active?.colorScheme) : undefined
  const locale = String(getLocale?.() ?? '').toLowerCase().startsWith('zh') ? 'zh' : 'en'

  const [boot, setBoot] = useState(null)
  const [loading, setLoading] = useState(true)
  const [bootError, setBootError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [tagFilter, setTagFilter] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [tab, setTab] = useState('overview')
  const [editing, setEditing] = useState(null)
  const [storeOpen, setStoreOpen] = useState(false)
  const [githubOpen, setGithubOpen] = useState(false)
  const [updateBusy, setUpdateBusy] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [selectedIds, setSelectedIds] = useState([])
  const [ai, setAi] = useState(null)
  const [toast, setToast] = useState(null)
  const [modal, setModal] = useState(null)
  const [importing, setImporting] = useState(false)
  const [backingUp, setBackingUp] = useState(false)
  const [savingModel, setSavingModel] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const searchRef = useRef(null)
  const importRef = useRef(null)
  const detailAbortRef = useRef(null)
  const detailRequestRef = useRef(0)
  const selectedIdRef = useRef(null)
  const didInitialSelect = useRef(false)

  const notify = (kind, message) => { if (message) setToast({ id: `${Date.now()}-${Math.random()}`, kind, message }) }

  // Async completions must never paint one skill's detail while another row
  // is selected. The ref is updated synchronously when selection changes.
  const select = (id) => { selectedIdRef.current = id; setSelectedId(id) }
  const isCurrent = (id) => selectedIdRef.current === id

  useEffect(() => {
    if (!toast) return
    const timeout = setTimeout(() => setToast(null), toast.kind === 'error' ? 6500 : 3600)
    return () => clearTimeout(timeout)
  }, [toast])

  useEffect(() => {
    let alive = true
    rpc('bootstrap', { locale }).then((data) => {
      if (!alive) return
      setBoot(data); setLoading(false)
      const first = data.library.skills[0]
      if (first && !didInitialSelect.current && !compact) { didInitialSelect.current = true; void openSkill(first.id) }
    }).catch((err) => { if (alive) { setBootError(errorText(t, err)); setLoading(false) } })
    return () => { alive = false; detailAbortRef.current?.abort?.() }
  }, [])

  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        if (document.querySelector('.sf-modal-backdrop, .sf-drawer-backdrop')) return
        event.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!boot) return
    const valid = new Set([...boot.library.skills, ...boot.library.trash].map((item) => item.id))
    setSelectedIds((old) => old.filter((id) => valid.has(id)))
  }, [boot?.library])

  const validModels = useMemo(() => {
    const out = []
    for (const group of boot?.models?.groups ?? []) {
      for (const model of group.models ?? []) out.push({ provider: group.id, model: model.id, label: `${group.name} / ${model.name}`, group: group.name, groupId: group.id, modelName: model.name })
    }
    return out
  }, [boot?.models])

  const storedModel = boot?.settings?.model ?? null
  const selectedModel = useMemo(() => {
    const pick = (value) => value && validModels.find((item) => item.provider === value.provider && item.model === value.model)
    return pick(storedModel) ?? pick(boot?.models?.default) ?? validModels[0] ?? null
  }, [storedModel, boot?.models, validModels])
  const selectedModelKey = selectedModel ? `${selectedModel.provider}::${selectedModel.model}` : ''
  const selectedModelLabel = selectedModel?.label ?? t('modelNone')
  const modelsAvailable = Boolean(boot?.models?.available && selectedModel)

  const refreshListing = async () => {
    try {
      const listing = await rpc('library.list')
      setBoot((old) => old ? { ...old, library: listing } : old)
      return listing
    } catch { return null }
  }

  const refreshAll = async (announce = true) => {
    if (refreshing) return
    setRefreshing(true)
    try {
      const data = await rpc('bootstrap', { locale })
      setBoot(data)
      const activeId = selectedIdRef.current
      if (activeId) {
        try {
          const fresh = await rpc('skill.get', { id: activeId })
          if (isCurrent(activeId)) setDetail(fresh)
        } catch {
          if (isCurrent(activeId)) { setDetail(null); select(null) }
        }
      }
      if (announce) notify('success', t('toast.refreshed'))
    } catch (err) { notify('error', errorText(t, err)) } finally { setRefreshing(false) }
  }

  const openSkill = async (id) => {
    detailAbortRef.current?.abort?.()
    const controller = new AbortController()
    detailAbortRef.current = controller
    const requestId = ++detailRequestRef.current
    setEditing(null)
    detailAbortRef.current = controller
    select(id)
    setTab('overview')
    setDetailLoading(true)
    setDetail(null)
    try {
      const record = await rpc('skill.get', { id }, controller.signal)
      if (requestId === detailRequestRef.current) setDetail(record)
    } catch (err) {
      if (err?.name !== 'AbortError' && requestId === detailRequestRef.current) {
        notify('error', errorText(t, err))
        select(null)
      }
    } finally {
      if (requestId === detailRequestRef.current) setDetailLoading(false)
    }
  }

  const applyRecord = async (record, { exitEditing = false } = {}) => {
    if (exitEditing) { setEditing(null); setTab('overview') }
    select(record.id)
    setDetail(record)
    await refreshListing()
  }

  const updateDetail = async (record) => {
    if (isCurrent(record.id)) setDetail(record)
    await refreshListing()
  }

  const guarded = (action) => {
    if (!editing) { action(); return }
    setModal({
      type: 'confirm', title: t('editor.unsaved'), body: t('editor.unsaved'), confirmLabel: t('editor.back'),
      onConfirm: async () => { setModal(null); setEditing(null); action() },
    })
  }

  const startNew = () => guarded(() => { setEditing({ mode: 'new' }); select(null); setDetail(null); setTab('overview') })
  const startEdit = () => { if (detail) setEditing({ mode: 'edit' }) }

  const onEditorSaved = async (record, info = {}) => {
    if (info.exit) {
      setEditing(null); setTab('overview'); select(record.id); setDetail(record)
    } else {
      setEditing({ mode: 'edit' }); select(record.id); setDetail(record)
    }
    await refreshListing()
  }

  const changeModel = async (event) => {
    const key = event.target.value
    const model = validModels.find((item) => `${item.provider}::${item.model}` === key)
    if (!model || savingModel) return
    setSavingModel(true)
    try {
      const result = await rpc('settings.setModel', { model: { provider: model.provider, model: model.model } })
      setBoot((old) => ({ ...old, settings: result }))
      notify('success', t('toast.modelSaved'))
    } catch (err) { notify('error', errorText(t, err)) } finally { setSavingModel(false) }
  }

  const openAI = (mode, skill) => {
    if (!modelsAvailable) { notify('error', t('ai.noModel')); return }
    setAi({ key: `${Date.now()}-${Math.random()}`, skillId: skill.id, skillName: skill.name, mode })
  }

  const openDescription = () => {
    if (!detail) return
    if (!modelsAvailable) { notify('error', t('ai.noModel')); return }
    if (detail.readOnly || !['active', 'draft'].includes(detail.state)) { notify('info', t('zh.noEligible')); return }
    setModal({ type: 'zhDescription', detail })
  }

  const openDescriptionBatch = () => {
    if (!modelsAvailable) { notify('error', t('ai.noModel')); return }
    const eligible = (library?.skills ?? []).filter((item) => selectedIds.includes(item.id) && !item.readOnly && ['active', 'draft'].includes(item.state))
    if (!eligible.length) { notify('info', t('zh.noEligible')); return }
    if (eligible.length > 20) { notify('error', t('zh.tooMany', { n: eligible.length })); return }
    setModal({ type: 'zhBatch', items: eligible })
  }

  const onDescriptionApplied = async (record) => {
    if (isCurrent(record.id)) setDetail(record)
    await refreshListing()
  }

  const checkUpdate = async () => {
    if (!detail || updateBusy) return
    setUpdateBusy(true)
    try {
      const info = await rpc('updates.check', { id: detail.id })
      if (!info.available) {
        notify('info', info.type === 'github' && info.pathPresent === false ? t('update.pathMissing') : t('update.upToDate'))
        return
      }
      setModal({ type: 'update', info })
    } catch (err) { notify('error', errorText(t, err)) } finally { setUpdateBusy(false) }
  }

  const onUpdateApplied = async (result) => {
    if (result.outcome === 'draft' && result.draft) {
      setEditing(null); select(result.draft.id); setDetail(result.draft); setTab('overview'); await refreshListing()
    } else if (result.skill) {
      if (isCurrent(result.skill.id)) setDetail(result.skill)
      await refreshListing()
    }
  }

  const toggleFavorite = async (record = detail) => {
    if (!record) return
    try {
      const updated = await rpc('skill.updateMeta', { id: record.id, favorite: !record.favorite })
      if (isCurrent(record.id)) setDetail(updated)
      await refreshListing()
      notify('success', t(updated.favorite ? 'toast.favoriteAdded' : 'toast.favoriteRemoved'))
    } catch (err) { notify('error', errorText(t, err)) }
  }

  const updateMeta = async (patch) => {
    if (!detail) return
    const id = detail.id
    try {
      const updated = await rpc('skill.updateMeta', { id, ...patch })
      if (isCurrent(id)) setDetail(updated)
      await refreshListing()
      return updated
    } catch (err) { notify('error', errorText(t, err)); throw err }
  }

  const copyToDraft = async () => {
    if (!detail) return
    try {
      const record = await rpc('skill.copyToDraft', { id: detail.id })
      notify('success', t('toast.copied'))
      await applyRecord(record)
    } catch (err) { notify('error', errorText(t, err)) }
  }

  const exportSkill = async () => {
    if (!detail) return
    try {
      const archive = await rpc('archive.exportSkill', { id: detail.id })
      downloadBase64(archive.dataBase64, archive.filename, archive.mime)
      notify('success', t('toast.exported'))
    } catch (err) { notify('error', errorText(t, err)) }
  }

  const disableSkill = async () => {
    if (!detail) return
    try {
      const record = await rpc('skill.disable', { id: detail.id })
      notify('success', t('toast.disabled'))
      await updateDetail(record)
    } catch (err) { notify('error', errorText(t, err)) }
  }

  const enableSkill = async (acknowledgeWarnings = false) => {
    if (!detail) return
    try {
      const record = await rpc('skill.enable', { id: detail.id, acknowledgeWarnings })
      notify('success', t('toast.enabled'))
      await updateDetail(record)
    } catch (err) {
      if (err?.code === 'WARNINGS_NEED_ACK') setModal({ type: 'warnings', title: t('enable.warningsTitle'), body: t('enable.warningsBody'), issues: err.details?.issues ?? [], confirmLabel: t('detail.enable'), onConfirm: () => enableSkill(true) })
      else notify('error', errorText(t, err))
    }
  }

  const publishFromDetail = async ({ replace = false, acknowledgeWarnings = false } = {}) => {
    if (!detail) return
    try {
      const record = await rpc('draft.publish', { id: detail.id, replace, acknowledgeWarnings })
      notify('success', t('publish.done'))
      await applyRecord(record)
    } catch (err) {
      if (err?.code === 'WARNINGS_NEED_ACK') setModal({ type: 'warnings', title: t('publish.warningsTitle'), body: t('publish.warningsBody'), issues: err.details?.issues ?? [], confirmLabel: t('editor.confirmPublish'), onConfirm: () => publishFromDetail({ replace, acknowledgeWarnings: true }) })
      else if (err?.code === 'NAME_CONFLICT') setModal({ type: 'publishConflict', name: detail.name, onConfirm: () => publishFromDetail({ replace: true }) })
      else notify('error', errorText(t, err))
    }
  }

  const deleteSkill = () => {
    if (!detail) return
    setModal({
      type: 'confirm', title: t('delete.title'), body: t('delete.body', { name: detail.name }), confirmLabel: t('delete.confirm'), danger: true,
      onConfirm: async () => {
        try {
          await rpc('skill.delete', { id: detail.id })
          const record = await rpc('skill.get', { id: detail.id })
          setModal(null); setDetail(record); await refreshListing(); notify('success', t('delete.done'))
        } catch (err) { setModal(null); notify('error', errorText(t, err)) }
      },
    })
  }

  const permanentDelete = () => {
    if (!detail) return
    setModal({
      type: 'confirm', title: t('delete.permanentTitle'), body: t('delete.permanentBody', { name: detail.name }), confirmLabel: t('delete.permanentConfirm'), danger: true,
      onConfirm: async () => {
        try {
          const targetId = detail.id
          await rpc('skill.delete', { id: targetId, permanent: true })
          setModal(null); setDetail(null); select(null); await refreshListing(); notify('success', t('delete.permanentDone'))
        } catch (err) { setModal(null); notify('error', errorText(t, err)) }
      },
    })
  }

  const restoreTrash = async () => {
    if (!detail) return
    try {
      const record = await rpc('skill.restoreTrash', { id: detail.id })
      notify('success', t('delete.restoreDone'))
      await updateDetail(record)
    } catch (err) { notify('error', errorText(t, err)) }
  }

  const runBulk = async (operation, extra = {}, { clear = true, ids = selectedIds } = {}) => {
    if (!ids.length || bulkBusy) return null
    const activeDetailId = detail?.id ?? null
    setBulkBusy(true)
    try {
      const result = await rpc('bulk', { ids, operation, ...extra })
      notify(result.failed ? 'error' : 'success', t('toast.bulkDone', { ok: result.succeeded, failed: result.failed }))
      if (clear) setSelectedIds([])
      const listing = await refreshListing()
      if (activeDetailId && ids.includes(activeDetailId)) {
        try {
          const fresh = await rpc('skill.get', { id: activeDetailId })
          if (isCurrent(activeDetailId)) setDetail(fresh)
        } catch {
          if (isCurrent(activeDetailId)) { setDetail(null); select(null) }
        }
      }
      return result
    } catch (err) { notify('error', errorText(t, err)); return null } finally { setBulkBusy(false) }
  }

  const bulkWithState = async (operation) => {
    if (bulkBusy) return
    const wanted = operation === 'enable' ? 'disabled' : 'active'
    const items = (library?.skills ?? []).filter((item) => selectedIds.includes(item.id) && item.state === wanted && !item.readOnly)
    if (!items.length) { notify('info', t('nav.noApplicable')); return }
    const ids = items.map((item) => item.id)
    if (operation === 'enable') {
      const warned = items.filter((item) => item.validation.warningCount > 0)
      if (warned.length > 0) {
        setModal({
          type: 'warnings',
          title: t('enable.warningsTitle'),
          body: t('enable.warningsBody'),
          issues: warned.flatMap((item) => (item.validation.warnings ?? []).map((warning) => ({ ...warning, path: warning.path ? `${item.name}: ${warning.path}` : item.name }))),
          confirmLabel: t('nav.bulkEnable'),
          onConfirm: () => runBulk('enable', { acknowledgeWarnings: true }, { ids }),
        })
        return
      }
    }
    await runBulk(operation, {}, { ids })
  }

  const onImportFile = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setImporting(true)
    try {
      const dataBase64 = await fileToBase64(file)
      const result = await rpc('archive.upload', { dataBase64 })
      if (result.kind === 'skills') {
        await refreshListing()
        if (result.drafts?.[0]) { select(result.drafts[0].id); setDetail(result.drafts[0]); setTab('overview'); setEditing(null) }
        notify(result.skipped?.length ? 'error' : 'success', `${t('import.success', { n: result.drafts.length })}${result.skipped?.length ? ` ${t('import.skipped', { n: result.skipped.length })}` : ''}`)
      } else if (result.kind === 'backup') {
        setModal({ type: 'restore', preview: result })
      }
    } catch (err) { notify('error', errorText(t, err)) } finally { setImporting(false) }
  }

  const exportLibrary = async () => {
    if (backingUp) return
    setBackingUp(true)
    try {
      const archive = await rpc('archive.exportLibrary')
      downloadBase64(archive.dataBase64, archive.filename, archive.mime)
      notify('success', t('toast.backupExported'))
    } catch (err) { notify('error', errorText(t, err)) } finally { setBackingUp(false) }
  }

  const library = boot?.library
  const counts = useMemo(() => ({
    all: library?.skills?.length ?? 0,
    active: library?.skills?.filter((item) => item.state === 'active').length ?? 0,
    draft: library?.skills?.filter((item) => item.state === 'draft').length ?? 0,
    disabled: library?.skills?.filter((item) => item.state === 'disabled').length ?? 0,
    readonly: library?.skills?.filter((item) => item.state === 'readonly').length ?? 0,
    favorite: library?.skills?.filter((item) => item.favorite).length ?? 0,
    trash: library?.trash?.length ?? 0,
  }), [library])

  const rows = useMemo(() => {
    if (!library) return []
    let source = filter === 'trash' ? library.trash : library.skills
    if (filter === 'favorite') source = source.filter((item) => item.favorite)
    else if (!['all', 'trash'].includes(filter)) source = source.filter((item) => item.state === filter)
    if (tagFilter) source = source.filter((item) => item.tags.includes(tagFilter))
    const needle = query.trim().toLowerCase()
    if (needle) source = source.filter((item) => `${item.name}\n${item.description}\n${item.tags.join(' ')}`.toLowerCase().includes(needle))
    return source.map((item, index) => ({ item, index })).sort((a, b) => Number(b.item.favorite) - Number(a.item.favorite) || a.index - b.index).map(({ item }) => item)
  }, [library, filter, tagFilter, query])

  if (loading) {
    return <div className="sf-root sf-boot"><div className="sf-boot-mark"><FoundryGlyph size={40}/></div><Spinner size={22}/><span>{t('loading')}</span></div>
  }
  if (bootError || !boot) {
    return <div className="sf-root sf-boot"><Notice tone="error" icon="alert">{bootError || t('error.generic')}</Notice><Button icon="refresh" onClick={() => window.location.reload()}>{t('retry')}</Button></div>
  }

  const inventoryVisible = !editing && (!compact || !selectedId)
  const workspaceVisible = !editing && (!compact || Boolean(selectedId))

  return (
    <div className="sf-root" data-theme={scheme || 'auto'} data-compact={compact ? 'true' : 'false'}>
      <header className="sf-topbar">
        <div className="sf-brand">
          <div className="sf-brand-mark"><FoundryGlyph size={25}/></div>
          <div className="sf-brand-copy">
            <div className="sf-brand-line"><h1>{t('title')}</h1><span className="sf-brand-eyebrow">SKILL FOUNDRY</span></div>
            <p>{t('subtitle')}</p>
          </div>
        </div>
        <div className="sf-top-actions">
          <label className="sf-model-picker" title={t('model')}>
            <Icon name="sparkles" size={15}/>
            <select aria-label={t('model')} value={selectedModelKey} onChange={changeModel} disabled={!validModels.length || savingModel || Boolean(editing)}>
              {validModels.length === 0 ? <option value="">{t('modelNone')}</option> : null}
              {boot.models.groups.map((group) => <optgroup key={group.id} label={group.name}>{group.models.map((model) => <option key={`${group.id}::${model.id}`} value={`${group.id}::${model.id}`}>{model.name}</option>)}</optgroup>)}
            </select>
            {savingModel ? <Spinner size={13}/> : null}
          </label>
          <span className="sf-local-pill"><Icon name="lock" size={12}/>{t('localOnly')}</span>
          <div className="sf-top-divider"/>
          <Button variant="ghost" size="sm" icon="book" onClick={() => setModal({ type: 'template' })} title={t('template')}>{t('template')}</Button>
          <Button variant="ghost" size="sm" icon="globe" onClick={() => guarded(() => setStoreOpen(true))} disabled={Boolean(editing)}>{t('store.open')}</Button>
          <Button variant="ghost" size="sm" icon="download" onClick={() => guarded(() => setGithubOpen(true))} disabled={Boolean(editing)}>{t('github.open')}</Button>
          <Button variant="ghost" size="sm" icon="copy" onClick={() => guarded(() => setShareOpen(true))} disabled={Boolean(editing)}>{t('share.open')}</Button>
          <Button variant="ghost" size="sm" icon="download" onClick={() => guarded(exportLibrary)} busy={backingUp} disabled={Boolean(editing)}>{t('backup')}</Button>
          <Button variant="ghost" size="sm" icon="upload" onClick={() => guarded(() => importRef.current?.click())} busy={importing} disabled={Boolean(editing)}>{t('import')}</Button>
          <Button variant="primary" size="sm" icon="plus" onClick={startNew}>{t('new')}</Button>
          <IconButton icon="refresh" label={t('refresh')} onClick={() => guarded(() => refreshAll(true))} variant="outline" disabled={refreshing || Boolean(editing)}/>
          <input ref={importRef} type="file" accept=".zip,application/zip" hidden onChange={onImportFile}/>
        </div>
      </header>

      <div className="sf-body">
        {storeOpen ? (
          <StoreView t={t} locale={locale} onBack={() => setStoreOpen(false)} onInstalled={async () => { await refreshListing() }} onOpenSkill={(record) => { setStoreOpen(false); setEditing(null); select(record.id); setDetail(record); setTab('overview'); void refreshListing() }} notify={notify}/>
        ) : editing ? (
          <Editor key={`${editing.mode}-${detail?.id ?? 'new'}`} t={t} detail={editing.mode === 'new' ? null : detail} template={boot.template?.template ?? ''} onSaved={onEditorSaved} onBack={() => setEditing(null)} notify={notify}/>
        ) : (
          <div className="sf-layout">
            {inventoryVisible ? (
              <aside className="sf-inventory">
                <div className="sf-search-box">
                  <Icon name="search" size={17}/>
                  <input ref={searchRef} value={query} onChange={(e) => { setQuery(e.target.value); setSelectedIds([]) }} placeholder={t('searchPlaceholder')} aria-label={t('searchPlaceholder')} spellCheck="false"/>
                  {query ? <button type="button" aria-label={t('nav.clear')} onClick={() => setQuery('')}><Icon name="x" size={14}/></button> : <kbd>⌘K</kbd>}
                </div>
                <div className="sf-inventory-head"><span>{t('nav.heading')}</span><span>{t('nav.count', { n: counts.all })}</span></div>
                <nav className="sf-filter-list" aria-label={t('nav.heading')}>
                  {FILTERS.map((item) => (
                    <button type="button" key={item} className={`sf-filter-row ${filter === item ? 'is-active' : ''}`} aria-pressed={filter === item} onClick={() => { setFilter(item); setSelectedIds([]) }}>
                      <span className="sf-filter-icon"><Icon name={FILTER_ICON[item]} size={16} filled={item === 'favorite' && filter === item}/></span>
                      <span>{t(`nav.${item}`)}</span>
                      <span className="sf-filter-count">{counts[item]}</span>
                    </button>
                  ))}
                </nav>
                {library.tags.length > 0 ? (
                  <div className="sf-tag-filter">
                    <Icon name="tag" size={14}/>
                    <select aria-label={t('nav.tags')} value={tagFilter} onChange={(e) => { setTagFilter(e.target.value); setSelectedIds([]) }}>
                      <option value="">{t('nav.tags')}</option>
                      {library.tags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                    </select>
                  </div>
                ) : null}
                {selectedIds.length > 0 ? (
                  <div className="sf-bulk-bar">
                    <div className="sf-bulk-top"><strong>{t('nav.selected', { n: selectedIds.length })}</strong><button type="button" className="sf-link-btn" onClick={() => setSelectedIds([])}>{t('nav.clear')}</button></div>
                    <div className="sf-bulk-actions">
                      <button type="button" disabled={bulkBusy || !modelsAvailable} onClick={openDescriptionBatch}><Icon name="sparkles" size={13}/>{t('zh.batchAction')}</button>
                      <button type="button" disabled={bulkBusy} onClick={() => runBulk('favorite')}><Icon name="star" size={13}/>{t('nav.bulkFavorite')}</button>
                      <button type="button" disabled={bulkBusy} onClick={() => runBulk('unfavorite')}><Icon name="star" size={13}/>{t('nav.bulkUnfavorite')}</button>
                      <button type="button" disabled={bulkBusy} onClick={() => setModal({ type: 'tag', ids: selectedIds })}><Icon name="tag" size={13}/>{t('nav.bulkTag')}</button>
                      <button type="button" disabled={bulkBusy} onClick={() => bulkWithState('disable')}><Icon name="pause" size={13}/>{t('nav.bulkDisable')}</button>
                      <button type="button" disabled={bulkBusy} onClick={() => bulkWithState('enable')}><Icon name="play" size={13}/>{t('nav.bulkEnable')}</button>
                      <button type="button" disabled={bulkBusy} className="is-danger" onClick={() => setModal({ type: 'confirm', title: t('delete.title'), body: t('delete.body', { name: t('nav.selected', { n: selectedIds.length }) }), confirmLabel: t('nav.bulkDelete'), danger: true, onConfirm: async () => { setModal(null); await runBulk('delete') } })}><Icon name="trash" size={13}/>{t('nav.bulkDelete')}</button>
                    </div>
                  </div>
                ) : null}
                <div className="sf-skill-list" role="list">
                  {rows.length === 0 ? <EmptyState icon={query ? 'search' : 'layers'} title={library.skills.length === 0 ? t('nav.noSkills') : t('nav.noMatch')}/> : rows.map((item) => (
                    <div key={item.id} role="listitem" className={`sf-skill-row ${selectedId === item.id ? 'is-selected' : ''}`} onClick={() => openSkill(item.id)}>
                      {item.state !== 'trash' ? <label className="sf-row-check" onClick={(event) => event.stopPropagation()}><input type="checkbox" checked={selectedIds.includes(item.id)} onChange={() => setSelectedIds((old) => old.includes(item.id) ? old.filter((id) => id !== item.id) : [...old, item.id])} aria-label={t('row.select', { name: item.name })}/><span className="sf-check-box"><Icon name="check" size={12}/></span></label> : null}
                      <div className={`sf-row-glyph sf-glyph-${item.state}`}><Icon name={item.state === 'readonly' ? 'lock' : item.state === 'draft' ? 'edit' : item.state === 'disabled' ? 'pause' : item.state === 'trash' ? 'trash' : 'sparkles'} size={17}/></div>
                      <div className="sf-row-copy">
                        <div className="sf-row-title"><button type="button" className="sf-row-open" aria-current={selectedId === item.id ? 'true' : undefined} onClick={(event) => { event.stopPropagation(); openSkill(item.id) }}>{item.name}</button>{item.origin === 'ai' ? <span className="sf-mini-ai"><Icon name="sparkles" size={10}/>AI</span> : null}</div>
                        <p>{item.description || t('detail.description')}</p>
                        <div className="sf-row-meta">
                          {filter === 'all' || filter === 'favorite' || filter === 'trash' ? <Badge tone={item.state === 'active' ? 'success' : item.state === 'draft' ? 'accent' : item.state === 'disabled' ? 'neutral' : item.state === 'readonly' ? 'violet' : 'warn'}>{t(`state.${item.state}`)}</Badge> : null}
                          {item.validation?.errorCount > 0 ? <span className="sf-row-stat is-error"><Icon name="alert" size={11}/>{t('row.errors', { n: item.validation.errorCount })}</span> : null}
                          {item.validation?.warningCount > 0 ? <span className="sf-row-stat is-warn"><Icon name="info" size={11}/>{t('row.warnings', { n: item.validation.warningCount })}</span> : null}
                          {item.tags.slice(0, 2).map((tag) => <span className="sf-row-tag" key={tag}>#{tag}</span>)}
                          {item.tags.length > 2 ? <span className="sf-row-tag">+{item.tags.length - 2}</span> : null}
                        </div>
                      </div>
                      <div className="sf-row-actions">
                        <button type="button" className="sf-row-ask" disabled={!modelsAvailable} title={!modelsAvailable ? t('ai.noModel') : t('row.ask')} aria-label={`${t('row.ask')} — ${item.name}`} onClick={(event) => { event.stopPropagation(); openAI('explain', item) }}><Icon name="sparkles" size={14}/><span>{t('row.ask')}</span></button>
                        <button type="button" className={`sf-row-star ${item.favorite ? 'is-on' : ''}`} aria-label={item.favorite ? t('row.unfavorite') : t('row.favorite')} title={item.favorite ? t('row.unfavorite') : t('row.favorite')} onClick={(event) => { event.stopPropagation(); toggleFavorite(item) }}><Icon name="star" size={15} filled={item.favorite}/></button>
                      </div>
                    </div>
                  ))}
                </div>
              </aside>
            ) : null}
            {workspaceVisible ? (
              <main className="sf-workspace">
                {detailLoading ? <div className="sf-workspace-loading"><Spinner size={24}/><span>{t('loading')}</span></div> : detail ? (
                  <DetailView t={t} locale={locale} detail={detail} tab={tab} setTab={setTab} compact={compact} modelsAvailable={modelsAvailable} updateBusy={updateBusy} onCheckUpdate={checkUpdate} onBack={() => { select(null); setDetail(null) }} onAskAI={() => openAI('explain', detail)} onReview={() => openAI('review', detail)} onDescribe={openDescription} onEdit={startEdit} onPublish={() => publishFromDetail()} onEnable={() => enableSkill()} onDisable={disableSkill} onDelete={deleteSkill} onPermanentDelete={permanentDelete} onRestore={restoreTrash} onCopy={copyToDraft} onExport={exportSkill} onToggleFavorite={() => toggleFavorite(detail)} onUpdateMeta={updateMeta} onDetailChange={updateDetail} notify={notify}/>
                ) : (
                  <div className="sf-welcome">
                    <div className="sf-welcome-art"><div className="sf-welcome-halo"/><div className="sf-welcome-mark"><FoundryGlyph size={56}/></div><div className="sf-welcome-spark sf-welcome-spark-a"><Icon name="sparkles" size={18}/></div><div className="sf-welcome-spark sf-welcome-spark-b"><Icon name="shield" size={15}/></div></div>
                    <div className="sf-welcome-copy">
                      <span className="sf-eyebrow">SKILL FOUNDRY · LOCAL WORKBENCH</span>
                      <h2>{t('detail.emptyTitle')}</h2>
                      <p>{t('detail.emptyBody')}</p>
                      <div className="sf-welcome-actions"><Button variant="primary" icon="plus" onClick={startNew}>{t('new')}</Button><Button icon="book" onClick={() => setModal({ type: 'template' })}>{t('template')}</Button></div>
                    </div>
                    <div className="sf-welcome-card">
                      <div className="sf-welcome-card-icon"><Icon name="sparkles" size={19}/></div>
                      <div><strong>{t('detail.emptyAsk')}</strong><p>{t('detail.emptyAskBody')}</p></div>
                    </div>
                  </div>
                )}
              </main>
            ) : null}
          </div>
        )}
      </div>

      {ai ? <AiDrawer key={ai.key} t={t} locale={locale} skillId={ai.skillId} skillName={ai.skillName} mode={ai.mode} models={boot.models} selectedModel={selectedModel} modelLabel={selectedModelLabel} onClose={() => setAi(null)} notify={notify}/> : null}
      {modal?.type === 'zhDescription' ? <DescriptionDialog t={t} detail={modal.detail} onClose={() => setModal(null)} onApplied={onDescriptionApplied} notify={notify}/> : null}
      {modal?.type === 'zhBatch' ? <DescriptionBatchDialog t={t} items={modal.items} modelLabel={selectedModelLabel} onClose={() => setModal(null)} onApplied={onDescriptionApplied} notify={notify}/> : null}
      {githubOpen ? <GitHubImportDialog t={t} locale={locale} onClose={() => setGithubOpen(false)} notify={notify} openSession={props.openSession} startSession={props.startSession}/> : null}
      {modal?.type === 'update' ? <UpdateDialog t={t} info={modal.info} onClose={() => setModal(null)} onApplied={onUpdateApplied} notify={notify}/> : null}
      {shareOpen ? <ShareImportDialog t={t} locale={locale} onClose={() => setShareOpen(false)} onImported={async (draft) => { setEditing(null); select(draft.id); setDetail(draft); setTab('overview'); await refreshListing() }} notify={notify}/> : null}
      {modal?.type === 'confirm' ? <ConfirmDialog t={t} modal={modal} onClose={() => setModal(null)}/> : null}
      {modal?.type === 'warnings' ? (
        <Modal title={modal.title} onClose={() => setModal(null)} width="620px" footer={<><Button onClick={() => setModal(null)}>{t('cancel')}</Button><Button variant="primary" onClick={() => { const action = modal.onConfirm; setModal(null); action() }}>{modal.confirmLabel}</Button></>}>
          <p>{modal.body}</p><IssueList issues={modal.issues} t={t}/>
        </Modal>
      ) : null}
      {modal?.type === 'publishConflict' ? (
        <Modal title={t('publish.conflictTitle')} onClose={() => setModal(null)} width="560px" footer={<><Button onClick={() => setModal(null)}>{t('publish.rename')}</Button><Button variant="danger" onClick={() => { const action = modal.onConfirm; setModal(null); action() }}>{t('publish.replace')}</Button></>}>
          <p>{t('publish.conflictBody', { name: modal.name })}</p>
        </Modal>
      ) : null}
      {modal?.type === 'tag' ? <TagDialog t={t} onClose={() => setModal(null)} busy={false} onSubmit={async (tag) => { setModal(null); await runBulk('tagAdd', { tag }) }}/> : null}
      {modal?.type === 'template' ? <TemplateDialog t={t} data={boot.template} onClose={() => setModal(null)}/> : null}
      {modal?.type === 'restore' ? <RestoreDialog t={t} locale={locale} preview={modal.preview} onClose={() => setModal(null)} onApplied={async (result) => { setModal(null); await refreshAll(false); notify('success', `${t('restore.success', result.summary)} ${result.summary.downgraded ? t('restore.downgradedCount', { n: result.summary.downgraded }) + ' ' : ''}${t('restore.backupAt', { name: result.preRestoreBackup })}`) }}/> : null}
      {toast ? <div className={`sf-toast sf-toast-${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}><Icon name={toast.kind === 'error' ? 'alert' : 'checkCircle'} size={17}/><span>{toast.message}</span><button type="button" aria-label={t('close')} onClick={() => setToast(null)}><Icon name="x" size={14}/></button></div> : null}
    </div>
  )
}

function ConfirmDialog({ t, modal, onClose }) {
  const [busy, setBusy] = useState(false)
  const confirm = async () => {
    if (busy) return
    setBusy(true)
    try { await modal.onConfirm?.() } finally { setBusy(false) }
  }
  return (
    <Modal title={modal.title} onClose={busy ? undefined : onClose} width="500px" footer={<><Button onClick={onClose} disabled={busy}>{t('cancel')}</Button><Button variant={modal.danger ? 'danger' : 'primary'} busy={busy} onClick={confirm}>{modal.confirmLabel || t('confirm')}</Button></>}>
      <p>{modal.body}</p>
    </Modal>
  )
}
