const P = {
  search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-3.7-3.7"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  upload: <><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></>,
  download: <><path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/></>,
  sparkles: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 15 .7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7L19 15Z"/></>,
  star: <path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.2 6.1-5.5-3-5.5 3 1.2-6.1L3.2 9.4l6.1-.8L12 3Z"/>,
  edit: <><path d="m4 20 4.2-1 10.6-10.6a2.1 2.1 0 0 0-3-3L5.2 16 4 20Z"/><path d="m14.5 6.8 3 3"/></>,
  trash: <><path d="M4 7h16M9 7V4h6v3M6.5 7l.8 12a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8l.8-12"/><path d="M10 11v5.5M14 11v5.5"/></>,
  archive: <><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/></>,
  restore: <><path d="M4 10a8 8 0 1 1 2 7"/><path d="M4 4v6h6"/></>,
  play: <path d="m8 5 11 7-11 7V5Z"/>,
  pause: <><path d="M8 5v14M16 5v14"/></>,
  refresh: <><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M6.1 8.2A7.5 7.5 0 0 1 19.8 12M4.2 12a7.5 7.5 0 0 0 13.7 3.8"/></>,
  chevron: <path d="m9 5 7 7-7 7"/>,
  chevronDown: <path d="m5 9 7 7 7-7"/>,
  arrowLeft: <><path d="M19 12H5M11 6l-6 6 6 6"/></>,
  check: <path d="m4.5 12.5 5 5 10-11"/>,
  x: <path d="M6 6l12 12M18 6 6 18"/>,
  file: <><path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v5h5"/></>,
  fileText: <><path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v5h5M9 12h6M9 16h6"/></>,
  history: <><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3 9"/><path d="M3 4v5h5M12 7v5l3.5 2"/></>,
  eye: <><path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
  shield: <><path d="M12 3 4.5 6v5.5c0 4.4 3 7.6 7.5 9.5 4.5-1.9 7.5-5.1 7.5-9.5V6L12 3Z"/><path d="m8.5 12 2.3 2.3 4.7-4.7"/></>,
  lock: <><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>,
  book: <><path d="M3 5.5c3.5-1 6.5-.4 9 1.7 2.5-2.1 5.5-2.7 9-1.7V19c-3.5-1-6.5-.4-9 1.7-2.5-2.1-5.5-2.7-9-1.7V5.5Z"/><path d="M12 7.2v13.5"/></>,
  send: <><path d="m21 3-7.2 18-4-7-7-4L21 3Z"/><path d="m9.8 14 11.2-11"/></>,
  stop: <rect x="6" y="6" width="12" height="12" rx="2"/>,
  tag: <><path d="M3 12V4h8l10 10-8 8L3 12Z"/><circle cx="7.5" cy="8.5" r="1.2"/></>,
  alert: <><path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17.3v.2"/></>,
  info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.2"/></>,
  checkCircle: <><circle cx="12" cy="12" r="9"/><path d="m8 12 2.6 2.6L16 9"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/></>,
  tagClose: <><path d="M6 6l12 12M18 6 6 18"/></>,
  layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/></>,
  code: <><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></>,
  globe: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 4.2 6.2 4.2 9S15 17.8 12 21c-3-3.2-4.2-6.2-4.2-9S9 6.2 12 3Z"/></>,
  folder: <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  undo: <><path d="M9 7 4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/></>,
}

export function Icon({ name, size = 18, strokeWidth = 1.8, filled = false, className = '', style }) {
  return (
    <svg className={`sf-icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={style}>
      {P[name] ?? P.info}
    </svg>
  )
}

/** Original foundry-spark glyph. The shell owns the tile and selected state. */
export function FoundryGlyph({ size = 20, filled = true, className = '' }) {
  return (
    <svg className={`sf-glyph ${className}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-dsh-panel-entry="skill-foundry">
      <path d="M10.8 2.3c.9 5 2.6 6.7 7.6 7.6-5 .9-6.7 2.6-7.6 7.6-.9-5-2.6-6.7-7.6-7.6 5-.9 6.7-2.6 7.6-7.6Z" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round"/>
      <path d="M18.4 14.1c.4 2.1 1.2 2.9 3.3 3.3-2.1.4-2.9 1.2-3.3 3.3-.4-2.1-1.2-2.9-3.3-3.3 2.1-.4 2.9-1.2 3.3-3.3Z" fill="currentColor" opacity=".82"/>
      <path d="M3.5 20.4h8.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" opacity=".55"/>
    </svg>
  )
}
