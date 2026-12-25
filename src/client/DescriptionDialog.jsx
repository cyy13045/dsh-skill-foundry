import { useEffect, useRef, useState } from 'react'
import { errorText, rpc } from './api.js'
import { Icon } from './icons.jsx'
import { Button, IssueList, Modal, Notice, Spinner } from './primitives.jsx'

/**
 * Single-skill Chinese description flow. Generating is read-only; accepting
 * is the only action that writes, through the same validation/version path.
 */
export function DescriptionDialog({ t, detail, onClose, onApplied, notify }) {
  const [phase, setPhase] = useState('generating')
  const [original, setOriginal] = useState(detail.description ?? '')
  const [candidate, setCandidate] = useState('')
  const [modelLabel, setModelLabel] = useState('')
  const [error, setError] = useState('')
  const [warnings, setWarnings] = useState([])
  const [saving, setSaving] = useState(false)
  const controllerRef = useRef(null)
  const requestRef = useRef(0)

  const generate = async () => {
    controllerRef.current?.abort?.()
    const controller = new AbortController()
    controllerRef.current = controller
    const token = ++requestRef.current
    setPhase('generating'); setError(''); setWarnings([])
    try {
      const result = await rpc('ai.describe', { id: detail.id, skipChinese: false }, controller.signal)
      if (token !== requestRef.current) return
      setOriginal(result.original ?? original)
      setCandidate(result.candidate ?? '')
      setModelLabel(result.model?.label ?? '')
      setPhase('ready')
    } catch (err) {
      if (token !== requestRef.current || err?.name === 'AbortError') return
      setError(errorText(t, err)); setPhase('error')
    }
  }

  useEffect(() => {
    void generate()
    return () => { requestRef.current += 1; controllerRef.current?.abort?.() }
  }, [detail.id])

  const accept = async (acknowledgeWarnings = false) => {
    if (saving) return
    setSaving(true); setError(''); setWarnings([])
    try {
      const record = await rpc('skill.updateDescription', { id: detail.id, description: candidate, expectedHash: detail.contentHash, acknowledgeWarnings })
      await onApplied(record)
      notify('success', t('zh.accepted'))
      onClose()
    } catch (err) {
      if (err?.code === 'WARNINGS_NEED_ACK') {
        setWarnings(err.details?.issues ?? [])
        setError(t('zh.warnings'))
      } else setError(errorText(t, err))
    } finally { setSaving(false) }
  }

  const running = phase === 'generating'
  return (
    <Modal title={t('zh.title')} onClose={saving ? undefined : onClose} width="760px" className="sf-description-modal" footer={<>
      <Button onClick={onClose} disabled={saving}>{t('close')}</Button>
      {phase === 'ready' ? <Button icon="refresh" onClick={generate} disabled={saving}>{t('zh.regenerate')}</Button> : null}
      {warnings.length ? <Button variant="primary" icon="check" busy={saving} onClick={() => accept(true)}>{t('zh.acceptAck')}</Button> : null}
      {phase === 'ready' && !warnings.length ? <Button variant="primary" icon="check" busy={saving} disabled={!candidate.trim()} onClick={() => accept(false)}>{t('zh.accept')}</Button> : null}
    </>}>
      <p className="sf-modal-lede">{t('zh.note')}</p>
      {modelLabel ? <p className="sf-fineprint">{t('zh.model', { model: modelLabel })}</p> : null}
      {running ? <div className="sf-inline-loading"><Spinner size={18}/>{t('zh.generating')}</div> : null}
      <div className="sf-zh-original">
        <div className="sf-zh-label">{t('zh.original')}</div>
        <p>{original || t('detail.notSet')}</p>
      </div>
      <label className="sf-field sf-zh-candidate">
        <span>{t('zh.candidate')}</span>
        <textarea data-autofocus rows={4} value={candidate} onChange={(event) => { setCandidate(event.target.value); setWarnings([]); if (error) setError('') }} placeholder={t('zh.candidatePlaceholder')} disabled={running || saving} spellCheck="false"/>
      </label>
      {error ? <Notice tone={warnings.length ? 'warn' : 'error'} icon="alert">{error}</Notice> : null}
      {warnings.length ? <IssueList issues={warnings} t={t}/> : null}
    </Modal>
  )
}

/**
 * Batch Chinese descriptions: generate serially with the currently selected
 * DSH model, but require an explicit accept for every candidate.
 */
export function DescriptionBatchDialog({ t, items: initialItems, modelLabel, onClose, onApplied, notify }) {
  const [items, setItems] = useState(() => initialItems.map((item) => ({
    id: item.id, name: item.name, description: item.description ?? '', contentHash: item.contentHash,
    status: 'pending', original: item.description ?? '', candidate: '', error: '', warnings: [], busy: false,
  })))
  const [phase, setPhase] = useState('running')
  const [modelUsed, setModelUsed] = useState('')
  const stoppedRef = useRef(false)
  const controllerRef = useRef(null)
  const aliveRef = useRef(true)

  const patch = (id, update) => setItems((old) => old.map((item) => item.id === id ? { ...item, ...(typeof update === 'function' ? update(item) : update) } : item))

  const requestOne = async (id, signal) => {
    patch(id, { status: 'generating', error: '', warnings: [], candidate: '', busy: false })
    try {
      const result = await rpc('ai.describe', { id, skipChinese: true }, signal)
      if (!aliveRef.current) return false
      patch(id, { status: result.skipped ? 'skipped' : 'ready', original: result.original ?? '', candidate: result.candidate ?? '', modelLabel: result.model?.label ?? '' })
      if (result.model?.label) setModelUsed(result.model.label)
      return true
    } catch (err) {
      if (!aliveRef.current) return false
      if (err?.name === 'AbortError' || signal.aborted) patch(id, { status: 'cancelled' })
      else patch(id, { status: 'error', error: errorText(t, err) })
      return false
    }
  }

  useEffect(() => {
    aliveRef.current = true
    stoppedRef.current = false
    const controller = new AbortController()
    controllerRef.current = controller
    ;(async () => {
      for (const item of initialItems) {
        if (stoppedRef.current || controller.signal.aborted) break
        await requestOne(item.id, controller.signal)
      }
      if (!aliveRef.current) return
      if (stoppedRef.current) {
        setItems((old) => old.map((item) => item.status === 'pending' ? { ...item, status: 'cancelled' } : item))
        setPhase('stopped')
      } else setPhase('done')
    })()
    return () => { aliveRef.current = false; controllerRef.current?.abort?.() }
  }, [])

  const stop = () => {
    stoppedRef.current = true
    controllerRef.current?.abort?.()
    setPhase('stopped')
    setItems((old) => old.map((item) => item.status === 'generating' ? { ...item, status: 'cancelled' } : item.status === 'pending' ? { ...item, status: 'cancelled' } : item))
  }

  const retry = async (item) => {
    if (item.busy || phase === 'running') return
    const controller = new AbortController()
    controllerRef.current = controller
    await requestOne(item.id, controller.signal)
  }

  const accept = async (item, acknowledgeWarnings = false) => {
    if (item.busy || item.status !== 'ready') return
    patch(item.id, { busy: true, error: '', warnings: [] })
    try {
      const record = await rpc('skill.updateDescription', { id: item.id, description: item.candidate, expectedHash: item.contentHash, acknowledgeWarnings })
      patch(item.id, { status: 'accepted', busy: false, contentHash: record.contentHash })
      await onApplied(record)
      notify('success', `${t('zh.accepted')} · ${item.name}`)
    } catch (err) {
      if (err?.code === 'WARNINGS_NEED_ACK') patch(item.id, { busy: false, warnings: err.details?.issues ?? [], error: t('zh.warnings') })
      else patch(item.id, { busy: false, error: errorText(t, err) })
    }
  }

  const reject = (item) => patch(item.id, { status: 'rejected', warnings: [], error: '' })
  const running = phase === 'running'
  const close = () => { controllerRef.current?.abort?.(); onClose() }

  return (
    <Modal title={t('zh.batchTitle')} onClose={close} width="900px" className="sf-zh-batch-modal" footer={<>
      <Button onClick={close}>{t('close')}</Button>
      {running ? <Button variant="secondary" icon="stop" onClick={stop}>{t('zh.stop')}</Button> : null}
    </>}>
      <p className="sf-modal-lede">{t('zh.batchNote')}</p>
      <div className="sf-zh-batch-summary">
        <span>{t('zh.count', { n: initialItems.length })}</span>
        <span>{t('zh.model', { model: modelUsed || modelLabel })}</span>
        {running ? <Spinner size={15}/> : null}
      </div>
      {!running ? <Notice tone={phase === 'stopped' ? 'warn' : 'neutral'} icon={phase === 'stopped' ? 'stop' : 'info'}>{phase === 'stopped' ? t('zh.cancelled') : t('zh.done')}</Notice> : null}
      <div className="sf-zh-batch-list">
        {items.map((item) => (
          <article key={item.id} className={`sf-zh-batch-row is-${item.status}`} aria-busy={item.status === 'generating' || item.busy}>
            <header>
              <strong>{item.name}</strong>
              {item.status === 'pending' ? <span className="sf-fineprint">{t('loading')}</span> : null}
              {item.status === 'generating' ? <span className="sf-inline-loading"><Spinner size={13}/>{t('zh.generating')}</span> : null}
              {item.status === 'ready' ? <span className="sf-fineprint">{t('zh.candidate')}</span> : null}
              {item.status === 'accepted' ? <span className="sf-zh-ok"><Icon name="checkCircle" size={14}/>{t('zh.accepted')}</span> : null}
              {item.status === 'rejected' ? <span className="sf-fineprint">{t('zh.rejected')}</span> : null}
              {item.status === 'skipped' ? <span className="sf-fineprint">{t('zh.skipped')}</span> : null}
              {item.status === 'cancelled' ? <span className="sf-fineprint">{t('zh.cancelled')}</span> : null}
              {item.status === 'error' ? <span className="is-error"><Icon name="alert" size={13}/>{t('zh.error')}</span> : null}
            </header>
            {['generating', 'ready', 'accepted', 'rejected', 'error'].includes(item.status) ? (
              <div className="sf-zh-compare">
                <div><span className="sf-zh-label">{t('zh.original')}</span><p>{item.original || t('detail.notSet')}</p></div>
                {['ready', 'accepted', 'rejected', 'error'].includes(item.status) && item.candidate ? (
                  <label className="sf-field"><span className="sf-zh-label">{t('zh.candidate')}</span><textarea rows={3} value={item.candidate} disabled={item.status !== 'ready' || item.busy} onChange={(event) => patch(item.id, { candidate: event.target.value, error: '', warnings: [] })} placeholder={t('zh.candidatePlaceholder')} spellCheck="false"/></label>
                ) : null}
              </div>
            ) : null}
            {item.error ? <Notice tone={item.warnings.length ? 'warn' : 'error'} icon="alert">{item.error}</Notice> : null}
            {item.warnings.length ? <IssueList issues={item.warnings} t={t}/> : null}
            {item.status === 'ready' ? (
              <div className="sf-zh-row-actions">
                {item.warnings.length ? <Button size="sm" variant="primary" icon="check" busy={item.busy} onClick={() => accept(item, true)}>{t('zh.acceptAck')}</Button> : <Button size="sm" variant="primary" icon="check" busy={item.busy} disabled={!item.candidate.trim()} onClick={() => accept(item, false)}>{t('zh.accept')}</Button>}
                <Button size="sm" icon="x" disabled={item.busy} onClick={() => reject(item)}>{t('zh.reject')}</Button>
              </div>
            ) : null}
            {['error', 'cancelled'].includes(item.status) && !running ? <div className="sf-zh-row-actions"><Button size="sm" icon="refresh" onClick={() => retry(item)}>{t('zh.retry')}</Button></div> : null}
          </article>
        ))}
      </div>
    </Modal>
  )
}
