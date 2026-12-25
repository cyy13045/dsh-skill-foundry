import { useState } from 'react'
import { errorText, rpc } from './api.js'
import { Icon } from './icons.jsx'
import { Button, Modal, Notice } from './primitives.jsx'

export function GitHubImportDialog({ t, locale, onClose, notify, openSession, startSession }) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [fallback, setFallback] = useState(false)
  const [copied, setCopied] = useState(false)

  const submit = async () => {
    if (busy || !url.trim()) return
    setBusy(true); setError('')
    try {
      const started = await rpc('github.startImport', { url: url.trim(), locale })
      setResult(started)
      if (started.session?.mode === 'sent') {
        notify('success', t('github.started', { repo: started.repository, commit: started.commit.slice(0, 10) }))
        const opened = typeof openSession === 'function' ? openSession(started.session.sessionId) : false
        if (opened) { onClose(); return }
      } else {
        const prefilled = typeof startSession === 'function' ? startSession(started.prompt) : false
        if (prefilled) {
          notify('info', t('github.prefillStarted'))
          onClose(); return
        }
        setFallback(true)
      }
    } catch (err) { setError(errorText(t, err)) } finally { setBusy(false) }
  }

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(result?.prompt ?? '')
      setCopied(true); setTimeout(() => setCopied(false), 1600)
    } catch { setError(t('error.generic')) }
  }

  return (
    <Modal title={t('github.title')} onClose={busy ? undefined : onClose} width="700px" className="sf-github-modal" footer={<>
      <Button onClick={onClose} disabled={busy}>{t('github.close')}</Button>
      {!result ? <Button variant="primary" icon="download" busy={busy} disabled={!url.trim()} onClick={submit}>{busy ? t('github.starting') : t('github.start')}</Button> : null}
      {fallback ? <Button variant="primary" icon={copied ? 'check' : 'copy'} onClick={copyPrompt}>{copied ? t('github.copied') : t('github.copy')}</Button> : null}
    </>}>
      {!result ? (
        <>
          <p className="sf-modal-lede">{t('github.subtitle')}</p>
          <label className="sf-field">
            <span>{t('github.url')}</span>
            <input data-autofocus type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder={t('github.urlPlaceholder')} spellCheck="false" onKeyDown={(event) => { if (event.key === 'Enter') void submit() }}/>
          </label>
          <Notice tone="neutral" icon="shield">{t('github.note')}</Notice>
          {error ? <Notice tone="error" icon="alert">{error}</Notice> : null}
        </>
      ) : (
        <>
          <div className="sf-github-pinned"><Icon name="checkCircle" size={16}/><div><strong>{t('github.repo', { repo: result.repository })}</strong><span>{t('github.commit', { commit: result.commit.slice(0, 12) })}</span></div></div>
          {result.session?.mode === 'sent' ? <Notice tone="success" icon="checkCircle">{t('github.started', { repo: result.repository, commit: result.commit.slice(0, 10) })}</Notice> : null}
          {result.session?.mode !== 'sent' && !fallback ? <Notice tone="warn" icon="info">{t('github.prefill')}</Notice> : null}
          {fallback ? <><Notice tone="warn" icon="info">{t('github.prefillFallback')}</Notice><label className="sf-field"><span>{t('github.prompt')}</span><textarea readOnly rows={12} value={result.prompt}/></label></> : null}
          {error ? <Notice tone="error" icon="alert">{error}</Notice> : null}
        </>
      )}
    </Modal>
  )
}
