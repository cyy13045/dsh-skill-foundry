import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { errorText, rpc } from './api.js'
import { Icon } from './icons.jsx'
import { Markdown } from './markdown.jsx'
import { Button, IconButton, Notice, Spinner } from './primitives.jsx'

function ContextMeta({ t, context, extras, files, selected, toggle, started }) {
  const textFiles = (files ?? []).filter((file) => file.path !== 'SKILL.md' && file.kind === 'text' && !file.sensitive)
  return (
    <details className="sf-ai-context">
      <summary>
        <span><Icon name="layers" size={15}/>{t('ai.contextTitle')}</span>
        <Icon name="chevronDown" size={15}/>
      </summary>
      <div className="sf-ai-context-body">
        <p className="sf-fineprint">{t('ai.contextDefault')}</p>
        {textFiles.length > 0 ? (
          <>
            <div className="sf-ai-context-label">{t('ai.extraFiles')}</div>
            <div className="sf-ai-files">
              {textFiles.map((file) => (
                <label key={file.path} className="sf-check-row">
                  <input type="checkbox" checked={selected.includes(file.path)} onChange={() => toggle(file.path)} disabled={started && context?.busy} />
                  <span className="sf-check-box"><Icon name="check" size={12}/></span>
                  <span className="sf-check-name">{file.path}</span>
                  <span className="sf-check-size">{file.size} B</span>
                </label>
              ))}
            </div>
          </>
        ) : <p className="sf-fineprint">{t('ai.noExtra')}</p>}
        <p className="sf-fineprint">{t('ai.fileSelectionNote')}</p>
        {context?.included ? (
          <div className="sf-ai-sent">
            <div><Icon name="checkCircle" size={14}/>{t('ai.included', { files: context.included.map((item) => `${item.path}${item.truncated ? ` (${t('ai.truncated')})` : ''}${item.redacted ? ` (${t('ai.redacted')})` : ''}`).join(', ') })}</div>
            {context.skipped?.length ? <div className="is-muted"><Icon name="info" size={14}/>{t('ai.skipped', { files: context.skipped.map((item) => `${item.path} — ${t(`reason.${item.reason}`)}`).join(', ') })}</div> : null}
          </div>
        ) : null}
      </div>
    </details>
  )
}

export function AiDrawer({ t, locale, skillId, skillName, mode = 'explain', models, selectedModel, modelLabel, onClose, notify }) {
  const [detail, setDetail] = useState(null)
  const [selected, setSelected] = useState([])
  const [messages, setMessages] = useState([])
  const [answer, setAnswer] = useState('')
  const [chatId, setChatId] = useState(null)
  const [context, setContext] = useState(null)
  const [resultModel, setResultModel] = useState(modelLabel || '')
  const [usage, setUsage] = useState(null)
  const [createdAt, setCreatedAt] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)
  const [question, setQuestion] = useState('')
  const controllerRef = useRef(null)
  const didAuto = useRef(false)
  const panelRef = useRef(null)
  const scrollRef = useRef(null)
  const stopRef = useRef(false)
  const abortOnUnmount = useRef(false)

  const isExplain = mode === 'explain'
  const extraCandidates = useMemo(() => (detail?.files ?? []).filter((file) => file.path !== 'SKILL.md' && file.kind === 'text' && !file.sensitive), [detail])

  useEffect(() => {
    abortOnUnmount.current = false
    let alive = true
    rpc('skill.get', { id: skillId }).then((value) => { if (alive) setDetail(value) }).catch((err) => { if (alive) setError(errorText(t, err)) })
    const previousFocus = document.activeElement
    const onKey = (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); close(); return }
      if (event.key !== 'Tab' || !panelRef.current) return
      const focusables = [...panelRef.current.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null)
      if (!focusables.length) { event.preventDefault(); panelRef.current.focus(); return }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (!panelRef.current.contains(document.activeElement)) { event.preventDefault(); first.focus() }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    const appRoot = document.querySelector('.sf-root')
    appRoot?.setAttribute('inert', '')
    document.addEventListener('keydown', onKey)
    requestAnimationFrame(() => panelRef.current?.focus?.())
    return () => {
      alive = false
      abortOnUnmount.current = true
      controllerRef.current?.abort?.()
      document.removeEventListener('keydown', onKey)
      appRoot?.removeAttribute('inert')
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [skillId, mode])

  const scrollToEnd = () => requestAnimationFrame(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  })

  useEffect(() => { scrollToEnd() }, [messages, answer, loading])

  const runInitial = async (include = selected) => {
    if (loading || !models?.available) return
    const controller = new AbortController()
    controllerRef.current = controller
    stopRef.current = false
    setLoading(true)
    setError('')
    setExpired(false)
    setMessages([])
    setAnswer('')
    setChatId(null)
    setContext(null)
    setUsage(null)
    try {
      const result = await rpc(isExplain ? 'ai.explain' : 'ai.review', { id: skillId, include, locale, ...(selectedModel ? { model: selectedModel } : {}) }, controller.signal)
      if (controller.signal.aborted) return
      setContext(result.context)
      setResultModel(result.model?.label || modelLabel || '')
      setUsage(result.usage ?? null)
      setCreatedAt(result.createdAt ?? null)
      if (isExplain) {
        setChatId(result.chatId)
        setMessages([{ role: 'assistant', text: result.answer }])
      } else {
        setAnswer(result.report)
      }
    } catch (err) {
      if (err?.name !== 'AbortError' && !controller.signal.aborted) setError(errorText(t, err))
    } finally {
      if (controllerRef.current === controller) { setLoading(false); controllerRef.current = null }
    }
  }

  useEffect(() => {
    if (didAuto.current || !detail || !models?.available) return
    didAuto.current = true
    runInitial([])
  }, [detail, models?.available])

  const toggle = (filePath) => setSelected((old) => old.includes(filePath) ? old.filter((p) => p !== filePath) : [...old, filePath])

  const stop = () => {
    stopRef.current = true
    controllerRef.current?.abort?.()
    setLoading(false)
  }

  const close = () => {
    controllerRef.current?.abort?.()
    onClose?.()
  }

  const sendFollowUp = async () => {
    const text = question.trim()
    if (!text || !chatId || loading) return
    setQuestion('')
    setError('')
    setExpired(false)
    setMessages((old) => [...old, { role: 'user', text }])
    const controller = new AbortController()
    controllerRef.current = controller
    stopRef.current = false
    setLoading(true)
    try {
      const result = await rpc('ai.followup', { chatId, question: text }, controller.signal)
      if (controller.signal.aborted) return
      setMessages((old) => [...old, { role: 'assistant', text: result.answer }])
      setUsage(result.usage ?? usage)
    } catch (err) {
      if (err?.name !== 'AbortError' && !controller.signal.aborted) {
        if (err?.code === 'EXPLAIN_CHAT_NOT_FOUND') { setExpired(true); setError(t('ai.expired')) }
        else if (err?.code === 'MODEL_UNAVAILABLE' || err?.code === 'NO_MODEL') setError(errorText(t, err))
        else setError(t('ai.followupError'))
      }
    } finally {
      if (controllerRef.current === controller) { setLoading(false); controllerRef.current = null }
    }
  }

  const started = isExplain ? Boolean(chatId) : Boolean(answer) || loading
  const title = isExplain ? t('ai.titleExplain') : t('ai.titleReview')
  const subtitle = isExplain ? t('ai.subtitleExplain') : t('ai.subtitleReview')
  const activeModel = resultModel || modelLabel || t('modelNone')

  return createPortal(
    <div className="sf-drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}>
      <aside ref={panelRef} className="sf-ai-drawer" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header className="sf-ai-head">
          <div className="sf-ai-head-mark"><Icon name={isExplain ? 'sparkles' : 'shield'} size={19}/></div>
          <div className="sf-ai-head-copy">
            <h2>{title}</h2>
            <p>{subtitle}</p>
          </div>
          <IconButton icon="x" label={t('ai.close')} onClick={close}/>
        </header>
        <div className="sf-ai-skillbar">
          <div>
            <span className="sf-eyebrow">{t('ai.about', { name: '' }).trim()}</span>
            <strong>{skillName}</strong>
          </div>
          <span className="sf-ai-model" title={t('model')}><Icon name="sparkles" size={13}/>{activeModel}</span>
        </div>
        {!models?.available ? <div className="sf-ai-scroll"><Notice tone="warn" icon="alert">{t('ai.noModel')}</Notice></div> : (
          <div ref={scrollRef} className="sf-ai-scroll" aria-live="polite">
            <ContextMeta t={t} context={context} extras={extraCandidates} files={detail?.files} selected={selected} toggle={toggle} started={started} />
            {error ? <Notice tone="error" icon="alert">{error}</Notice> : null}
            {isExplain ? (
              <div className="sf-ai-messages">
                {messages.map((message, index) => (
                  <div key={index} className={`sf-ai-message sf-ai-${message.role}`}>
                    <div className="sf-ai-message-role">{message.role === 'assistant' ? <><Icon name="sparkles" size={13}/>{t('ai.assistant')}</> : t('ai.you')}</div>
                    {message.role === 'assistant' ? <Markdown source={message.text}/> : <div className="sf-ai-user-text">{message.text}</div>}
                  </div>
                ))}
                {loading ? <div className="sf-ai-thinking"><Spinner size={16}/>{t('ai.thinkingExplain')}</div> : null}
              </div>
            ) : (
              <>
                {loading && !answer ? <div className="sf-ai-thinking"><Spinner size={16}/>{t('ai.thinkingReview')}</div> : null}
                {answer ? <div className="sf-ai-review"><div className="sf-ai-report-label"><Icon name="shield" size={14}/>{t('ai.reviewReport')}</div><Markdown source={answer}/></div> : null}
                {loading && answer ? <div className="sf-ai-thinking"><Spinner size={16}/>{t('ai.thinkingReview')}</div> : null}
              </>
            )}
            {createdAt ? <div className="sf-ai-meta-line">{activeModel}{usage?.totalTokens ? ` · ${usage.totalTokens} tokens` : ''}</div> : null}
          </div>
        )}
        <footer className="sf-ai-foot">
          {models?.available ? (
            <>
              {isExplain ? (
                <div className="sf-ai-compose">
                  <textarea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t('ai.followupPlaceholder')} disabled={!chatId || loading || expired} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendFollowUp() } }}/>
                  {loading ? <Button icon="stop" onClick={stop} variant="secondary">{t('ai.stop')}</Button> : <Button icon="send" variant="primary" disabled={!chatId || !question.trim() || expired} onClick={sendFollowUp}>{t('ai.send')}</Button>}
                </div>
              ) : null}
              <div className="sf-ai-actions">
                {!loading && !started ? <Button variant="primary" icon="sparkles" onClick={() => runInitial(selected)}>{isExplain ? t('ai.askExplain') : t('ai.askReview')}</Button> : null}
                {!loading && started ? <Button variant="ghost" icon="refresh" onClick={() => runInitial(selected)}>{isExplain ? (selected.length ? t('ai.rerun') : t('ai.againExplain')) : (selected.length ? t('ai.rerunReview') : t('ai.againReview'))}</Button> : null}
                {loading && !isExplain ? <Button icon="stop" onClick={stop}>{t('ai.stop')}</Button> : null}
              </div>
              <p className="sf-ai-disclaimer"><Icon name="info" size={13}/>{t('ai.disclaimer')}</p>
            </>
          ) : <Button variant="secondary" onClick={close}>{t('close')}</Button>}
        </footer>
      </aside>
    </div>,
    document.body,
  )
}
