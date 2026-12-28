import { useEffect, useRef, useState } from 'react'
import { asObjectList, asText, asTextList, errorText, formatDate, localizedText, rpc } from './api.js'
import { Icon } from './icons.jsx'
import { Markdown } from './markdown.jsx'
import { Badge, Button, EmptyState, Modal, Notice, Spinner } from './primitives.jsx'

function StoreDetail({ t, locale, detail, installing, trusted, autoReview, onClose, onInstall }) {
  const local = localizedText(detail, locale)
  const versions = asObjectList(detail.versions)
  const latest = (detail.latestVersion && typeof detail.latestVersion === 'object' ? detail.latestVersion : null) ?? versions.find((item) => item.version === detail.version) ?? {}
  const tags = asTextList(detail.tags)
  const license = asText(detail.license)
  const compatibility = asText(detail.compatibility)
  const publisher = asText(detail.publisher?.displayName)
  const installLabel = trusted
    ? (autoReview ? t('store.install.trustedReview') : t('store.install.trusted'))
    : (autoReview ? t('store.install.review') : t('store.install'))
  return (
    <Modal title={local.name || detail.name} onClose={installing ? undefined : onClose} width="760px" className="sf-store-detail" footer={<>
      <Button onClick={onClose} disabled={installing}>{t('store.close')}</Button>
      <Button variant="primary" icon="download" busy={installing} onClick={() => onInstall(detail)}>{installLabel}</Button>
    </>}>
      <div className="sf-store-detail-top">
        <Badge tone="accent">{t('store.version', { version: asText(latest.version) || '—' })}</Badge>
        {license ? <Badge tone="neutral">{license}</Badge> : null}
        {compatibility ? <Badge tone="neutral">{compatibility}</Badge> : null}
      </div>
      <p className="sf-store-detail-desc">{local.summary || t('detail.notSet')}</p>
      {asText(detail.description) && asText(detail.description) !== local.summary ? <p className="sf-fineprint">{asText(detail.description)}</p> : null}
      <dl className="sf-store-meta">
        <div><dt>{t('store.publisher')}</dt><dd>{publisher || t('store.publisherFallback')}</dd></div>
        <div><dt>{t('store.license')}</dt><dd>{license || t('detail.notSet')}</dd></div>
        <div><dt>{t('store.updated')}</dt><dd>{formatDate(latest.publishedAt ?? latest.updatedAt ?? detail.updatedAt, locale)}</dd></div>
        <div><dt>{t('store.digest')}</dt><dd><code className="sf-store-digest">{asText(latest.digest) || '—'}</code></dd></div>
      </dl>
      {tags.length ? <div className="sf-store-tags">{tags.map((tag) => <span className="sf-row-tag" key={tag}>#{tag}</span>)}</div> : null}
      {versions.length ? (
        <div className="sf-store-versions">
          <span className="sf-zh-label">{t('store.versions')}</span>
          <div>{versions.map((item) => <span key={asText(item.version)} className={`sf-store-version ${item.version === latest.version ? 'is-current' : ''}`}>{asText(item.version)}</span>)}</div>
        </div>
      ) : null}
      <Notice tone="neutral" icon="shield">{t(trusted ? 'store.installNote.trusted' : autoReview ? 'store.installNote.review' : 'store.installNote.untrusted')}</Notice>
    </Modal>
  )
}

const OUTCOME_TITLE_KEY = {
  enabled_trusted: 'store.result.enabledTrusted',
  enabled_reviewed: 'store.result.enabledReviewed',
  draft_untrusted: 'store.result.draftUntrusted',
  draft_validation: 'store.result.draftValidation',
  draft_warnings: 'store.result.draftWarnings',
  draft_conflict: 'store.result.draftConflict',
  draft_publish_failed: 'store.result.draftPublishFailed',
  draft_review_hold: 'store.result.reviewHold',
  draft_review_reject: 'store.result.reviewReject',
  draft_review_failed: 'store.result.reviewFailed',
}

function ImportResult({ result, t, onOpen, onDismiss }) {
  if (!result) return null
  const record = result.skill ?? result.draft
  const outcomeKey = Object.hasOwn(OUTCOME_TITLE_KEY, result.outcome) ? OUTCOME_TITLE_KEY[result.outcome] : 'store.result.draftUntrusted'
  const title = t(outcomeKey)
  const tone = result.enabled ? 'success' : result.outcome === 'draft_review_reject' || result.outcome === 'draft_conflict' ? 'warn' : 'accent'
  return (
    <section className={`sf-store-import-result ${result.enabled ? 'is-enabled' : 'is-draft'}`} aria-live="polite">
      <div className="sf-store-import-result-head">
        <Icon name={result.enabled ? 'checkCircle' : 'shield'} size={18}/>
        <div><strong>{title}</strong><span>{asText(record?.name)}{asText(result.version?.version) ? ` · ${t('store.version', { version: asText(result.version.version) })}` : ''}</span></div>
        <Badge tone={tone}>{t(result.enabled ? 'state.active' : 'state.draft')}</Badge>
      </div>
      <p>{t(outcomeKey.replace('.result.', '.resultBody.'))}</p>
      {asText(result.review?.summary) && !result.review?.error ? <p className="sf-store-review-summary">{asText(result.review.summary)}</p> : null}
      {(record?.validation?.errorCount ?? record?.validation?.errors?.length ?? 0) || (record?.validation?.warningCount ?? record?.validation?.warnings?.length ?? 0) ? (
        <div className="sf-store-card-meta">
          {(record.validation.errorCount ?? record.validation.errors?.length ?? 0) ? <Badge tone="warn">{t('row.errors', { n: record.validation.errorCount ?? record.validation.errors.length })}</Badge> : null}
          {(record.validation.warningCount ?? record.validation.warnings?.length ?? 0) ? <Badge tone="warn">{t('row.warnings', { n: record.validation.warningCount ?? record.validation.warnings.length })}</Badge> : null}
        </div>
      ) : null}
      {result.review?.report ? <details className="sf-store-review-details"><summary>{t('store.result.report')}</summary><Markdown source={result.review.report}/></details> : null}
      <div className="sf-store-import-result-actions">
        <Button size="sm" icon="eye" onClick={() => onOpen?.(record)}>{t('store.result.open')}</Button>
        <Button size="sm" variant="ghost" onClick={onDismiss}>{t('store.close')}</Button>
      </div>
    </section>
  )
}

export function StoreView({ t, locale, onBack, onInstalled, onOpenSkill, notify }) {
  const [config, setConfig] = useState(null)
  const [urlInput, setUrlInput] = useState('')
  const [discovery, setDiscovery] = useState(null)
  const [items, setItems] = useState([])
  const [nextCursor, setNextCursor] = useState(null)
  const [loading, setLoading] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState('')
  const [filters, setFilters] = useState({ q: '', tag: '', license: '', compatibility: '', sort: 'relevance' })
  const [selected, setSelected] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [policySaving, setPolicySaving] = useState(false)
  const [trustOnConnect, setTrustOnConnect] = useState(false)
  const [lastImport, setLastImport] = useState(null)
  const requestRef = useRef(0)

  const updatePolicy = async (patch) => {
    if (policySaving) return
    setPolicySaving(true); setError('')
    try { setConfig(await rpc('store.setPolicy', patch)) }
    catch (err) { notify('error', errorText(t, err)) }
    finally { setPolicySaving(false) }
  }

  const policyHint = config?.trusted
    ? t(config.autoAiReview ? 'store.policyHint.trustedAuto' : 'store.policyHint.trusted')
    : t(config?.autoAiReview ? 'store.policyHint.untrustedAuto' : 'store.policyHint.untrusted')

  const policyPanel = (connected) => (
    <div className="sf-store-policy-card">
      <div className="sf-store-policy-options">
        {connected ? (
          <label className="sf-store-policy-option"><input type="checkbox" checked={Boolean(config.trusted)} disabled={policySaving || installing} onChange={(event) => updatePolicy({ storeUrl: config.url, trusted: event.target.checked })}/><span><strong>{t('store.trustStore')}</strong><small>{t('store.trustStoreHint')}</small></span></label>
        ) : (
          <label className="sf-store-policy-option"><input type="checkbox" checked={trustOnConnect} onChange={(event) => setTrustOnConnect(event.target.checked)}/><span><strong>{t('store.trustOnConnect')}</strong><small>{t('store.trustStoreHint')}</small></span></label>
        )}
        <label className="sf-store-policy-option"><input type="checkbox" checked={Boolean(config?.autoAiReview)} disabled={policySaving || installing} onChange={(event) => updatePolicy({ autoAiReview: event.target.checked })}/><span><strong>{t('store.autoAiReview')}</strong><small>{t('store.autoAiReviewHint')}</small></span></label>
      </div>
      {connected ? <p className="sf-store-policy-summary">{policyHint}</p> : null}
    </div>
  )

  const load = async (cursor = '', append = false) => {
    const token = ++requestRef.current
    setLoading(true); setError('')
    try {
      const result = await rpc('store.list', { ...filters, cursor })
      if (token !== requestRef.current) return
      setDiscovery(result.store)
      const incoming = asObjectList(result.items)
      setItems((old) => append ? [...old, ...incoming] : incoming)
      setNextCursor(result.nextCursor ?? null)
    } catch (err) {
      if (token === requestRef.current) setError(errorText(t, err))
    } finally { if (token === requestRef.current) setLoading(false) }
  }

  useEffect(() => {
    let alive = true
    rpc('store.config').then((value) => {
      if (!alive) return
      setConfig(value); setUrlInput(value.url ?? '')
      if (value.url) void load()
    }).catch((err) => { if (alive) { setConfig({ url: null }); setError(errorText(t, err)) } })
    return () => { alive = false; requestRef.current += 1 }
  }, [])

  const connect = async () => {
    if (connecting || !urlInput.trim()) return
    setConnecting(true); setError('')
    try {
      const result = await rpc('store.connect', { url: urlInput.trim(), ...(trustOnConnect ? { trusted: true } : {}) })
      setConfig({ url: result.url, trusted: result.trusted, trustedStores: result.trustedStores, autoAiReview: result.autoAiReview }); setDiscovery(result.discovery); setUrlInput(result.url)
      setTrustOnConnect(false)
      notify('success', t('store.configSaved'))
      await load()
    } catch (err) { setError(errorText(t, err)) } finally { setConnecting(false) }
  }

  const disconnect = async () => {
    if (connecting) return
    setConnecting(true); setError('')
    try {
      await rpc('store.disconnect')
      requestRef.current += 1
      setConfig({ url: null, trusted: false, trustedStores: config.trustedStores ?? [], autoAiReview: config.autoAiReview === true }); setUrlInput(''); setDiscovery(null); setItems([]); setNextCursor(null)
      notify('success', t('store.disconnected'))
    } catch (err) { setError(errorText(t, err)) } finally { setConnecting(false) }
  }

  const applyFilters = (patch) => {
    const next = { ...filters, ...patch }
    setFilters(next)
    void (async () => {
      const token = ++requestRef.current
      setLoading(true); setError('')
      try {
        const result = await rpc('store.list', next)
        if (token !== requestRef.current) return
        setDiscovery(result.store); setItems(asObjectList(result.items)); setNextCursor(result.nextCursor ?? null)
      } catch (err) { if (token === requestRef.current) setError(errorText(t, err)) }
      finally { if (token === requestRef.current) setLoading(false) }
    })()
  }

  const clearFilters = () => applyFilters({ q: '', tag: '', license: '', compatibility: '', sort: 'relevance' })
  const openDetail = async (item) => {
    if (detailLoading) return
    setDetailLoading(true); setError('')
    try { setSelected(await rpc('store.get', { id: item.id })) }
    catch (err) { notify('error', errorText(t, err)) }
    finally { setDetailLoading(false) }
  }
  const install = async (detail) => {
    if (installing) return
    setInstalling(true); setError('')
    try {
      const result = await rpc('store.install', { id: detail.id, version: detail.latestVersion?.version, locale })
      setSelected(null)
      setLastImport(result)
      notify(result.enabled ? 'success' : 'info', t(OUTCOME_TITLE_KEY[result.outcome] ?? 'store.installed'))
      onInstalled?.(result.skill ?? result.draft, result)
    } catch (err) { setError(errorText(t, err)) } finally { setInstalling(false) }
  }

  if (!config) return <div className="sf-store-view"><div className="sf-workspace-loading"><Spinner size={22}/><span>{t('loading')}</span></div></div>

  if (!config.url) {
    return (
      <div className="sf-store-view">
        <div className="sf-store-empty">
          <div className="sf-welcome-mark"><Icon name="globe" size={28}/></div>
          <h2>{t('store.noStoreTitle')}</h2>
          <p>{t('store.noStoreBody')}</p>
          <div className="sf-store-connect-row">
            <input data-autofocus type="url" value={urlInput} onChange={(event) => setUrlInput(event.target.value)} placeholder={t('store.addressPlaceholder')} aria-label={t('store.address')} spellCheck="false" onKeyDown={(event) => { if (event.key === 'Enter') void connect() }}/>
            <Button variant="primary" icon="globe" busy={connecting} disabled={!urlInput.trim()} onClick={connect}>{connecting ? t('store.connecting') : t('store.connect')}</Button>
          </div>
          {policyPanel(false)}
          <p className="sf-fineprint">{t('store.noDefault')}</p>
          {error ? <Notice tone="error" icon="alert">{error}</Notice> : null}
        </div>
      </div>
    )
  }

  let storeHost = ''
  try { storeHost = new URL(config.url).host } catch { storeHost = asText(config.url) }
  const storeName = asText(discovery?.name) || storeHost
  return (
    <div className="sf-store-view">
      <div className="sf-store-head">
        <div>
          <div className="sf-eyebrow">{t('store.title')}</div>
          <h2>{storeName}</h2>
          <p className="sf-fineprint">{config.url}</p>
        </div>
        <div className="sf-store-head-actions">
          <Button size="sm" icon="refresh" onClick={() => load()} busy={loading}>{t('store.refresh')}</Button>
          <Button size="sm" icon="x" onClick={disconnect} disabled={connecting}>{t('store.disconnect')}</Button>
        </div>
      </div>
      <p className="sf-store-lede">{t('store.subtitle')}</p>
      {policyPanel(true)}
      <ImportResult result={lastImport} t={t} onOpen={(record) => onOpenSkill?.(record)} onDismiss={() => setLastImport(null)}/>
      {error ? <Notice tone="error" icon="alert">{error}</Notice> : null}
      <div className="sf-store-filters">
        <label className="sf-store-search"><Icon name="search" size={15}/><input value={filters.q} onChange={(event) => setFilters((old) => ({ ...old, q: event.target.value }))} onKeyDown={(event) => { if (event.key === 'Enter') applyFilters({}) }} placeholder={t('store.searchPlaceholder')} aria-label={t('store.search')} spellCheck="false"/><Button size="sm" variant="primary" onClick={() => applyFilters({})} busy={loading}>{t('store.search')}</Button></label>
        <label className="sf-store-filter"><span>{t('store.sort')}</span><select value={filters.sort} onChange={(event) => applyFilters({ sort: event.target.value })}><option value="relevance">{t('store.sort.relevance')}</option><option value="updated">{t('store.sort.updated')}</option><option value="name">{t('store.sort.name')}</option></select></label>
        <label className="sf-store-filter"><span>{t('store.tag')}</span><input value={filters.tag} onChange={(event) => setFilters((old) => ({ ...old, tag: event.target.value }))} onBlur={() => filters.tag !== undefined && applyFilters({ tag: filters.tag })} placeholder={t('store.tagPlaceholder')}/></label>
        <label className="sf-store-filter"><span>{t('store.license')}</span><input value={filters.license} onChange={(event) => setFilters((old) => ({ ...old, license: event.target.value }))} onBlur={() => applyFilters({ license: filters.license })} placeholder={t('store.licensePlaceholder')}/></label>
        <label className="sf-store-filter"><span>{t('store.compatibility')}</span><input value={filters.compatibility} onChange={(event) => setFilters((old) => ({ ...old, compatibility: event.target.value }))} onBlur={() => applyFilters({ compatibility: filters.compatibility })} placeholder={t('store.compatibilityPlaceholder')}/></label>
        <Button size="sm" variant="ghost" icon="x" onClick={clearFilters}>{t('store.clear')}</Button>
      </div>
      <div className="sf-store-result-bar"><span>{t('store.results', { n: items.length })}</span>{loading ? <span className="sf-inline-loading"><Spinner size={13}/>{t('store.loading')}</span> : null}</div>
      {items.length === 0 && !loading ? <EmptyState icon="globe" title={t('store.empty')}/> : (
        <div className="sf-store-grid">
          {items.map((item) => {
            const local = localizedText(item, locale)
            const tags = asTextList(item.tags)
            return (
              <article className="sf-store-card" key={asText(item.id)}>
                <header><h3>{local.name || asText(item.name)}</h3><Badge tone="neutral">{asText(item.license) || '—'}</Badge></header>
                <p>{local.summary || t('detail.notSet')}</p>
                <div className="sf-store-card-meta">
                  <span>{asText(item.publisher?.displayName) || t('store.publisherFallback')}</span>
                  {asText(item.latestVersion?.version) ? <span>{t('store.version', { version: asText(item.latestVersion.version) })}</span> : null}
                  {tags.slice(0, 3).map((tag) => <span className="sf-row-tag" key={tag}>#{tag}</span>)}
                </div>
                <div className="sf-store-card-foot"><span className="sf-fineprint">{formatDate(item.updatedAt ?? item.latestVersion?.publishedAt, locale)}</span><Button size="sm" icon="eye" onClick={() => openDetail(item)}>{t('store.details')}</Button></div>
              </article>
            )
          })}
        </div>
      )}
      {nextCursor ? <div className="sf-store-more"><Button icon="chevronDown" onClick={() => load(nextCursor, true)} busy={loading}>{t('store.loadMore')}</Button></div> : null}
      {selected ? <StoreDetail t={t} locale={locale} detail={selected} installing={installing} trusted={config.trusted} autoReview={config.autoAiReview} onClose={() => setSelected(null)} onInstall={install}/> : null}
    </div>
  )
}
