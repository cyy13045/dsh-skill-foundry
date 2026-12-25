import { useState } from 'react'
import { errorText, rpc } from './api.js'
import { Button, IssueList, Modal, Notice } from './primitives.jsx'

export function UpdateDialog({ t, info, onClose, onApplied, notify }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [warnings, setWarnings] = useState([])
  const blocked = info.type === 'github' && info.pathPresent === false
  const apply = async (acknowledgeWarnings = false) => {
    if (busy || blocked) return
    setBusy(true); setError(''); setWarnings([])
    try {
      const result = await rpc('updates.apply', { id: info.id, acknowledgeWarnings })
      notify('success', t(result.outcome === 'draft' ? 'update.draftSaved' : 'update.updated'))
      await onApplied(result)
      onClose()
    } catch (err) {
      if (err?.code === 'WARNINGS_NEED_ACK') {
        setWarnings(err.details?.issues ?? []); setError(t('update.warnings'))
      } else setError(errorText(t, err))
    } finally { setBusy(false) }
  }
  const latest = info.type === 'store' ? t('update.version', { version: info.latestVersion }) : t('update.commit', { commit: String(info.latestCommit ?? '').slice(0, 12) })
  const current = info.type === 'store' ? t('update.version', { version: info.currentVersion }) : t('update.commit', { commit: String(info.currentCommit ?? '').slice(0, 12) })
  return (
    <Modal title={t('update.title')} onClose={busy ? undefined : onClose} width="640px" className="sf-update-modal" footer={<>
      <Button onClick={onClose} disabled={busy}>{t('cancel')}</Button>
      {!blocked && warnings.length ? <Button variant="primary" icon="refresh" busy={busy} onClick={() => apply(true)}>{t('update.confirmAck')}</Button> : null}
      {!blocked && !warnings.length ? <Button variant="primary" icon="refresh" busy={busy} onClick={() => apply(false)}>{info.locallyModified ? t('update.saveDraft') : t('update.apply')}</Button> : null}
    </>}>
      <div className="sf-update-compare">
        <div><span>{t('update.current')}</span><strong>{current}</strong></div>
        <span className="sf-update-arrow">→</span>
        <div><span>{t('update.latest')}</span><strong>{latest}</strong></div>
      </div>
      {blocked ? <Notice tone="warn" icon="alert">{t('update.pathMissing')}</Notice> : null}
      {info.locallyModified ? <Notice tone="warn" icon="edit">{t('update.localModified')}</Notice> : <Notice tone="neutral" icon="checkCircle">{t('update.clean')}</Notice>}
      {info.type === 'github' && info.warningCount > 0 && !info.locallyModified ? <p className="sf-fineprint">{t('detail.warnings', { n: info.warningCount })}</p> : null}
      {error ? <Notice tone={warnings.length ? 'warn' : 'error'} icon="alert">{error}</Notice> : null}
      {warnings.length ? <IssueList issues={warnings} t={t}/> : null}
    </Modal>
  )
}
