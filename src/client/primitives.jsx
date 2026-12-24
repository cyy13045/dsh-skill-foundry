import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './icons.jsx'
import { issueText } from './api.js'

export function Spinner({ size = 18, className = '' }) {
  return <span className={`sf-spinner ${className}`} style={{ width: size, height: size }} aria-hidden="true" />
}

export function Button({ variant = 'secondary', size = 'md', icon, children, busy = false, disabled = false, className = '', title, ...props }) {
  return (
    <button type="button" className={`sf-btn sf-btn-${variant} sf-btn-${size} ${className}`} disabled={disabled || busy} title={title} {...props}>
      {busy ? <Spinner size={size === 'sm' ? 14 : 16}/> : icon ? <Icon name={icon} size={size === 'sm' ? 15 : 17}/> : null}
      {children ? <span>{children}</span> : null}
    </button>
  )
}

export function IconButton({ icon, label, variant = 'ghost', size = 16, className = '', disabled = false, filled = false, ...props }) {
  return (
    <button type="button" className={`sf-icon-btn sf-icon-btn-${variant} ${className}`} aria-label={label} title={label} disabled={disabled} {...props}>
      <Icon name={icon} size={size} filled={filled}/>
    </button>
  )
}

export function Badge({ tone = 'neutral', children, dot = false, className = '', title }) {
  return (
    <span className={`sf-badge sf-badge-${tone} ${className}`} title={title}>
      {dot ? <span className="sf-badge-dot"/> : null}
      {children}
    </span>
  )
}

export function Modal({ title, children, footer = null, onClose, width = '640px', className = '', closeLabel = 'Close' }) {
  const dialogRef = useRef(null)
  useEffect(() => {
    const previous = document.activeElement
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose?.()
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = [...dialogRef.current.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null)
        if (!focusables.length) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (!dialogRef.current.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus() }
        else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
      }
    }
    const appRoot = document.querySelector('.sf-root')
    appRoot?.setAttribute('inert', '')
    document.addEventListener('keydown', onKey, true)
    requestAnimationFrame(() => {
      const target = dialogRef.current?.querySelector('[data-autofocus]') || dialogRef.current
      target?.focus?.()
    })
    return () => {
      document.removeEventListener('keydown', onKey, true)
      appRoot?.removeAttribute('inert')
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [onClose])
  return createPortal(
    <div className="sf-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose?.() }}>
      <div ref={dialogRef} className={`sf-modal ${className}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} tabIndex={-1} style={{ width: `min(${width}, calc(100vw - 32px))` }}>
        {title ? (
          <header className="sf-modal-head">
            <h2>{title}</h2>
            {onClose ? <IconButton icon="x" label={closeLabel} onClick={onClose}/> : null}
          </header>
        ) : null}
        <div className="sf-modal-body">{children}</div>
        {footer ? <footer className="sf-modal-foot">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  )
}

export function IssueList({ issues = [], t, compact = false }) {
  if (!issues.length) return null
  return (
    <ul className={`sf-issues ${compact ? 'sf-issues-compact' : ''}`}>
      {issues.map((issue, index) => {
        const error = issue.severity === 'error'
        return (
          <li key={`${issue.code}-${issue.path || ''}-${index}`} className={`sf-issue ${error ? 'sf-issue-error' : 'sf-issue-warning'}`}>
            <span className="sf-issue-mark"><Icon name={error ? 'alert' : 'info'} size={15}/></span>
            <div>
              <span className="sf-issue-severity">{t(error ? 'issues.severity.error' : 'issues.severity.warning')}</span>
              <span>{issueText(t, issue)}</span>
              {!compact && (issue.path || issue.target) && issue.code !== 'reference_missing' && issue.code !== 'reference_escapes_root' && issue.code !== 'reference_absolute' && issue.code !== 'sensitive_file' && issue.code !== 'script_attachment' ? (
                <code className="sf-issue-loc">{issue.path || issue.target}</code>
              ) : null}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function Notice({ tone = 'neutral', icon = 'info', children, className = '' }) {
  return (
    <div className={`sf-notice sf-notice-${tone} ${className}`} role={tone === 'error' ? 'alert' : undefined}>
      <Icon name={icon} size={16}/>
      <div>{children}</div>
    </div>
  )
}

export function EmptyState({ icon = 'layers', title, children }) {
  return (
    <div className="sf-empty">
      <div className="sf-empty-icon"><Icon name={icon} size={24}/></div>
      {title ? <h3>{title}</h3> : null}
      {children ? <p>{children}</p> : null}
    </div>
  )
}
