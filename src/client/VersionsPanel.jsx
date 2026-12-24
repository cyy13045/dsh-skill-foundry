import { useEffect, useRef, useState } from 'react'
import { diffLines } from 'diff'
import { errorText, formatBytes, formatDate, rpc } from './api.js'
import { Icon } from './icons.jsx'
import { Button, EmptyState, IssueList, Modal, Notice, Spinner } from './primitives.jsx'

export function VersionsPanel({ t, locale, detail, onDetailChange, notify }) {
  const [versions, setVersions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [viewing, setViewing] = useState(null)
  const [viewLoading, setViewLoading] = useState(false)
  const [rollbackTarget, setRollbackTarget] = useState(null)
  const [pendingWarnings, setPendingWarnings] = useState(null)
  const [busy, setBusy] = useState(false)
  const viewTokenRef = useRef(0)

  const load = async () => {
    setLoading(true); setError('')
    try {
      const result = await rpc('versions.list', { id: detail.id })
      setVersions(result.versions ?? [])
    } catch (err) { setError(errorText(t, err)) } finally { setLoading(false) }
  }

  useEffect(() => { load() }, [detail.id, detail.contentHash])

  const view = async (version) => {
    const token = ++viewTokenRef.current
    setViewing({ meta: version, loading: true })
    setViewLoading(true)
    try {
      const data = await rpc('versions.get', { id: detail.id, versionId: version.id })
      if (token !== viewTokenRef.current) return
      const parts = diffLines(detail.content ?? '', data.content ?? '')
      setViewing({ meta: version, data, parts })
    } catch (err) { if (token === viewTokenRef.current) setViewing({ meta: version, error: errorText(t, err) }) } finally { if (token === viewTokenRef.current) setViewLoading(false) }
  }

  const rollback = async (version, acknowledgeWarnings = false) => {
    if (busy) return
    setBusy(true)
    try {
      const updated = await rpc('versions.rollback', { id: detail.id, versionId: version.id, acknowledgeWarnings })
      setRollbackTarget(null)
      setPendingWarnings(null)
      viewTokenRef.current += 1
      setViewing(null)
      notify('success', t('toast.rollback'))
      onDetailChange(updated)
      await load()
    } catch (err) {
      if (err?.code === 'WARNINGS_NEED_ACK') {
        setRollbackTarget(null)
        setPendingWarnings({ version, issues: err.details?.issues ?? [] })
      } else { notify('error', errorText(t, err)) }
    } finally { setBusy(false) }
  }

  return (
    <div className="sf-versions-panel">
      <div className="sf-section-head">
        <div><h3>{t('versions.title')}</h3><p>{t('versions.count', { n: versions.length })}</p></div>
        <Button variant="ghost" size="sm" icon="refresh" onClick={load} busy={loading}>{t('refresh')}</Button>
      </div>
      {error ? <Notice tone="error" icon="alert">{error}</Notice> : null}
      {loading ? <div className="sf-inline-loading"><Spinner/>{t('loading')}</div> : versions.length === 0 ? <EmptyState icon="history">{t('versions.empty')}</EmptyState> : (
        <div className="sf-version-list">
          {versions.map((version, index) => (
            <div className="sf-version-row" key={version.id}>
              <div className="sf-version-line">
                <div className="sf-version-dot"><Icon name="clock" size={15}/></div>
                <div className="sf-version-copy">
                  <div className="sf-version-title">
                    <strong>{formatDate(version.createdAt, locale)}</strong>
                    <span className="sf-badge sf-badge-neutral">{t(`versions.reason.${version.reason}`)}</span>
                  </div>
                  <div className="sf-version-sub">{t('versions.files', { n: version.fileCount ?? 0 })} · {formatBytes(version.size ?? 0)} · <code>{version.id}</code></div>
                </div>
                <div className="sf-version-actions">
                  <Button variant="ghost" size="sm" icon="eye" onClick={() => view(version)}>{t('versions.view')}</Button>
                  <Button variant="ghost" size="sm" icon="undo" onClick={() => setRollbackTarget(version)}>{t('versions.rollback')}</Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {viewing ? (
        <Modal title={`${t('versions.diffTitle')} · ${formatDate(viewing.meta.createdAt, locale)}`} onClose={() => { viewTokenRef.current += 1; setViewing(null) }} width="900px" className="sf-diff-modal">
          <p className="sf-fineprint">{t('versions.diffNote')}</p>
          {viewing.loading ? <div className="sf-inline-loading"><Spinner/>{t('versions.loading')}</div> : viewing.error ? <Notice tone="error" icon="alert">{viewing.error}</Notice> : (
            <div className="sf-diff-view" role="region" aria-label={t('versions.diffTitle')}>
              {viewing.parts?.length ? viewing.parts.map((part, index) => part.value.split('\n').filter((line, i, arr) => !(i === arr.length - 1 && line === '')).map((line, lineIndex) => (
                <div key={`${index}-${lineIndex}`} className={`sf-diff-line ${part.added ? 'is-added' : part.removed ? 'is-removed' : 'is-context'}`}>
                  <span className="sf-diff-mark">{part.added ? '+' : part.removed ? '−' : ' '}</span>
                  <span>{line || ' '}</span>
                </div>
              ))) : <p>{t('versions.noDiff')}</p>}
            </div>
          )}
        </Modal>
      ) : null}
      {rollbackTarget ? (
        <Modal title={t('versions.rollbackTitle')} onClose={() => setRollbackTarget(null)} width="540px" footer={<><Button onClick={() => setRollbackTarget(null)}>{t('cancel')}</Button><Button variant="primary" icon="undo" busy={busy} onClick={() => rollback(rollbackTarget)}>{t('versions.rollbackConfirm')}</Button></>}>
          <p>{t('versions.rollbackBody')}</p>
          <p className="sf-modal-lede">{formatDate(rollbackTarget.createdAt, locale)} · {t(`versions.reason.${rollbackTarget.reason}`)} · {rollbackTarget.id}</p>
        </Modal>
      ) : null}
      {pendingWarnings ? (
        <Modal title={t('editor.warningsTitle')} onClose={() => setPendingWarnings(null)} width="620px" footer={<><Button onClick={() => setPendingWarnings(null)}>{t('cancel')}</Button><Button variant="primary" busy={busy} onClick={() => rollback(pendingWarnings.version, true)}>{t('versions.rollbackConfirm')}</Button></>}>
          <p>{t('editor.warningsBody')}</p>
          <IssueList issues={pendingWarnings.issues} t={t}/>
        </Modal>
      ) : null}
    </div>
  )
}
