import { useEffect, useRef, useState } from 'react'
import { errorText, formatDate, rpc } from './api.js'
import { Icon } from './icons.jsx'
import { Badge, Button, EmptyState, Modal, Notice, Spinner } from './primitives.jsx'

function localText(item, locale) {
  const code = locale === 'zh' ? 'zh-CN' : 'en'
  const localized = item?.localized?.[code] ?? item?.localized?.[code.split('-')[0]] ?? {}
  return {
    name: localized.name || item?.name || '',
    summary: localized.summary || localized.description || item?.description || '',
  }
}

function StoreDetail({ t, locale, detail, installing, onClose, onInstall }) {
  const local = localText(detail, locale)
  const latest = detail.latestVersion ?? detail.versions?.find((item) => item.version === detail.version) ?? {}
  return (
    <Modal title={local.name || detail.name} onClose={installing ? undefined : onClose} width="760px" className="sf-store-detail" footer={<>
      <Button onClick={onClose} disabled={installing}>{t('store.close')}</Button>
      <Button variant="primary" icon="download" busy={installing} onClick={() => onInstall(detail)}>{t('store.install')}</Button>
    </>}>
      <div className="sf-store-detail-top">
        <Badge tone="accent">{t('store.version', { version: latest.version ?? '—' })}</Badge>
        {detail.license ? <Badge tone="neutral">{detail.license}</Badge> : null}
        {detail.compatibility ? <Badge tone="neutral">{detail.compatibility}</Badge> : null}
      </div>
      <p className="sf-store-detail-desc">{local.summary || t('detail.notSet')}</p>
      {detail.description && detail.description !== local.summary ? <p className="sf-fineprint">{detail.description}</p> : null}
      <dl className="sf-store-meta">
        <div><dt>{t('store.publisher')}</dt><dd>{detail.publisher?.displayName || t('store.publisherFallback')}</dd></div>
        <div><dt>{t('store.license')}</dt><dd>{detail.license || t('detail.notSet')}</dd></div>
        <div><dt>{t('store.updated')}</dt><dd>{formatDate(latest.publishedAt ?? latest.updatedAt ?? detail.updatedAt, locale)}</dd></div>
        <div><dt>{t('store.digest')}</dt><dd><code className="sf-store-digest">{latest.digest || '—'}</code></dd></div>
      </dl>
      {detail.tags?.length ? <div className="sf-store-tags">{detail.tags.map((tag) => <span className="sf-row-tag" key={tag}>#{tag}</span>)}</div> : null}
      {detail.versions?.length ? (
        <div className="sf-store-versions">
          <span className="sf-zh-label">{t('store.versions')}</span>
          <div>{detail.versions.map((item) => <span key={item.version} className={`sf-store-version ${item.version === latest.version ? 'is-current' : ''}`}>{item.version}</span>)}</div>
        </div>
      ) : null}
      <Notice tone="neutral" icon="shield">{t('store.installNote')}</Notice>
    </Modal>
  )
}

export function StoreView({ t, locale, onBack, onInstalled, notify }) {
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
  const requestRef = useRef(0)

  const load = async (cursor = '', append = false) => {
    const token = ++requestRef.current
    setLoading(true); setError('')
    try {
      const result = await rpc('store.list', { ...filters, cursor })
      if (token !== requestRef.current) return
      setDiscovery(result.store)
      setItems((old) => append ? [...old, ...result.items] : result.items)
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
      const result = await rpc('store.connect', { url: urlInput.trim() })
      setConfig({ url: result.url }); setDiscovery(result.discovery); setUrlInput(result.url)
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
      setConfig({ url: null }); setUrlInput(''); setDiscovery(null); setItems([]); setNextCursor(null)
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
        setDiscovery(result.store); setItems(result.items); setNextCursor(result.nextCursor ?? null)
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
      const result = await rpc('store.install', { id: detail.id, version: detail.latestVersion?.version })
      setSelected(null)
      notify('success', t('store.installed'))
      onInstalled?.(result.draft)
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
          <p className="sf-fineprint">{t('store.noDefault')}</p>
          {error ? <Notice tone="error" icon="alert">{error}</Notice> : null}
        </div>
      </div>
    )
  }

  const storeName = discovery?.name ?? new URL(config.url).host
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
            const local = localText(item, locale)
            return (
              <article className="sf-store-card" key={item.id}>
                <header><h3>{local.name || item.name}</h3><Badge tone="neutral">{item.license || '—'}</Badge></header>
                <p>{local.summary || t('detail.notSet')}</p>
                <div className="sf-store-card-meta">
                  <span>{item.publisher?.displayName || t('store.publisherFallback')}</span>
                  {item.latestVersion?.version ? <span>{t('store.version', { version: item.latestVersion.version })}</span> : null}
                  {item.tags?.slice(0, 3).map((tag) => <span className="sf-row-tag" key={tag}>#{tag}</span>)}
                </div>
                <div className="sf-store-card-foot"><span className="sf-fineprint">{formatDate(item.updatedAt ?? item.latestVersion?.publishedAt, locale)}</span><Button size="sm" icon="eye" onClick={() => openDetail(item)}>{t('store.details')}</Button></div>
              </article>
            )
          })}
        </div>
      )}
      {nextCursor ? <div className="sf-store-more"><Button icon="chevronDown" onClick={() => load(nextCursor, true)} busy={loading}>{t('store.loadMore')}</Button></div> : null}
      {selected ? <StoreDetail t={t} locale={locale} detail={selected} installing={installing} onClose={() => setSelected(null)} onInstall={install}/> : null}
    </div>
  )
}
