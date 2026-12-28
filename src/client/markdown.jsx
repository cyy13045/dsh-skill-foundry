import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { MARKDOWN_SANITIZE_OPTIONS, hardenMarkdownNode } from './markdown-policy.js'

marked.setOptions({ gfm: true, breaks: false })

const hookedPurifiers = new WeakSet()
function installHook(purifier = DOMPurify) {
  if (hookedPurifiers.has(purifier)) return
  purifier.addHook('afterSanitizeAttributes', hardenMarkdownNode)
  hookedPurifiers.add(purifier)
}

export function sanitizeMarkdown(source, purifier = DOMPurify) {
  installHook(purifier)
  const html = marked.parse(String(source ?? ''))
  return purifier.sanitize(html, MARKDOWN_SANITIZE_OPTIONS)
}

export function renderMarkdown(source) {
  try {
    return sanitizeMarkdown(source)
  } catch {
    return ''
  }
}

export function Markdown({ source, className = '' }) {
  return <div className={`sf-markdown ${className}`} dangerouslySetInnerHTML={{ __html: renderMarkdown(source) }} />
}
