import { useState } from 'react'
import { errorText, formatDate, rpc } from './api.js'
import { Button, Modal, Notice } from './primitives.jsx'

function localText(skill, locale) {
  const code = locale === 'zh' ? 'zh-CN' : 'en'
  const local = skill?.localized?.[code] ?? skill?.localized?.[code.split('-')[0]] ?? {}
  return { name: local.name || skill?.name || '', summary: local.summary || local.description || skill?.description || '' }
}

export function ShareImportDialog({ t, locale, onClose, onImported, notify }) {
  const [url, setUrl] = useState('')
  const [info, setInfo] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const parse = async () => {
    if (busy || !url.trim()) return
    setBusy(true); setError(''); setInfo(null)
    try { setInfo(await rpc('share.parse', { url: url.trim() })) }
    catch (err) { setError(errorText(t, err)) } finally { setBusy(false) }
  }
  const importDraft = async () => {
    if (busy || !info) return
    setBusy(true); setError('')
    try {
      const result = await rpc('share.import', { url: url.trim(), confirmSwitch: Boolean(info.requiresStoreSwitch) })
      notify('success', t('share.imported'))
      onImported(result.draft)
      onClose()
    } catch (err) { setError(errorText(t, err)) } finally { setBusy(false) }
  }
  const local = info ? localText(info.skill, locale) : null
  const canImport = info?.available && !busy
  return (
    <Modal title={t('share.title')} onClose={busy ? undefined : onClose} width="700px" className="sf-share-modal" footer={<>
      <Button onClick={onClose} disabled={busy}>{t('cancel')}</Button>
      {info?.available ? <Button variant="primary" icon="download" busy={busy} disabled={!canImport} onClick={importDraft}>{info.requiresStoreSwitch ? t('share.confirmSwitch') : t('share.import')}</Button> : null}
    </>}>
      <p className="sf-modal-lede">{t('share.subtitle')}</p>
      <label className="sf-field">
        <span>{t('share.url')}</span>
        <div className="sf-share-url-row"><input data-autofocus type="url" value={url} onChange={(event) => { setUrl(event.target.value); setInfo(null); setError('') }} placeholder={t('share.urlPlaceholder')} spellCheck="false" onKeyDown={(event) => { if (event.key === 'Enter') void parse() }}/><Button variant="secondary" icon="eye" busy={busy && !info} disabled={!url.trim()} onClick={parse}>{t('share.parse')}</Button></div>
      </label>
      {error ? <Notice tone="error" icon="alert">{error}</Notice> : null}
      {info ? (
        <div className="sf-share-preview">
          <div className="sf-share-title-row"><h3>{local.name}</h3><span className={`sf-share-state is-${info.state}`}>{t(`share.state.${info.state}`) === `share.state.${info.state}` ? info.state : t(`share.state.${info.state}`)}</span></div>
          <p className="sf-share-desc">{local.summary}</p>
          <dl className="sf-store-meta">
            <div><dt>{t('share.publisher')}</dt><dd>{info.skill.publisher?.displayName || t('store.publisherFallback')}</dd></div>
            <div><dt>{t('share.version')}</dt><dd>{info.version.version}</dd></div>
            <div><dt>{t('share.license')}</dt><dd>{info.version.license || t('detail.notSet')}</dd></div>
            <div><dt>{t('share.digest')}</dt><dd><code className="sf-store-digest">{info.version.digest}</code></dd></div>
          </dl>
          {!info.available ? <Notice tone="warn" icon="alert">{t('share.unavailable')}</Notice> : null}
          {info.requiresStoreSwitch ? <Notice tone="warn" icon="globe">{t('share.switchTitle')}. {t('share.switchBody', { current: info.currentStoreUrl || t('share.noCurrentStore'), target: info.storeUrl })}</Notice> : <p className="sf-fineprint">{info.storeUrl}</p>}
          <p className="sf-fineprint">{t('share.note')}</p>
        </div>
      ) : null}
    </Modal>
  )
}
