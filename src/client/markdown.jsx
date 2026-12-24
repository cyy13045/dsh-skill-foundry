import { marked } from 'marked'
import DOMPurify from 'dompurify'

marked.setOptions({ gfm: true, breaks: false })

let hookInstalled = false
function installHook() {
  if (hookInstalled) return
  hookInstalled = true
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      const href = node.getAttribute('href') || ''
      if (/^https?:/i.test(href)) {
        node.setAttribute('target', '_blank')
        node.setAttribute('rel', 'noopener noreferrer')
      }
    }
  })
}

export function renderMarkdown(source) {
  installHook()
  try {
    const html = marked.parse(String(source ?? ''))
    return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } })
  } catch {
    return ''
  }
}

export function Markdown({ source, className = '' }) {
  return <div className={`sf-markdown ${className}`} dangerouslySetInnerHTML={{ __html: renderMarkdown(source) }} />
}
