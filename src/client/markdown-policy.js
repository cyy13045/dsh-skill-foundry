// Security policy for untrusted Markdown rendered inside the DSH web UI.
// Kept in a plain JS module so it can be unit-tested without a browser DOM.

export const MARKDOWN_FORBIDDEN_TAGS = Object.freeze([
  // Global CSS injection / UI redress.
  'style',
  // Interactive controls that can be used for in-app phishing forms.
  'form', 'button', 'textarea', 'select', 'option', 'optgroup',
  'fieldset', 'legend', 'label', 'dialog',
  // Inert / layout-abuse containers not produced by Markdown.
  'template', 'marquee', 'blink',
  // Elements that eagerly fetch remote media when rendered.
  'video', 'audio', 'source', 'track', 'picture',
])

export const MARKDOWN_FORBIDDEN_ATTRS = Object.freeze([
  // Inline CSS and URL-bearing attributes that load remote resources.
  'style', 'srcset', 'poster', 'background', 'action', 'formaction', 'ping',
])

export const MARKDOWN_SANITIZE_OPTIONS = Object.freeze({
  USE_PROFILES: Object.freeze({ html: true }),
  FORBID_TAGS: MARKDOWN_FORBIDDEN_TAGS,
  FORBID_ATTR: MARKDOWN_FORBIDDEN_ATTRS,
  // Prefix id/name attributes to avoid DOM clobbering of shell globals.
  SANITIZE_NAMED_PROPS: true,
})

// Inline raster images cannot execute script in an <img> context and do not
// trigger a network request. SVG data URLs stay blocked as defense in depth.
const SAFE_DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i
const STRIP_ATTRS = ['style', 'srcset', 'poster', 'background', 'action', 'formaction', 'ping', 'target']
const STRIP_INPUT_ATTRS = [...STRIP_ATTRS, 'name', 'value', 'form', 'src']

export function isSafeMarkdownResourceUrl(value) {
  return typeof value === 'string' && SAFE_DATA_IMAGE.test(value.trim())
}

function removeAttr(node, name) {
  if (typeof node.removeAttribute === 'function') node.removeAttribute(name)
}

/**
 * DOMPurify afterSanitizeAttributes hook. Runs for every surviving element.
 * - External links keep target=_blank with rel=noopener noreferrer.
 * - Only disabled GFM task-list checkboxes survive as <input> elements.
 * - Resource attributes are limited to inline raster data URLs so opening a
 *   preview cannot silently issue requests to remote or localhost services.
 */
export function hardenMarkdownNode(node) {
  if (!node || typeof node.getAttribute !== 'function') return
  const tag = String(node.tagName || '').toUpperCase()
  if (tag === 'INPUT') {
    const type = String(node.getAttribute('type') || '').toLowerCase()
    const disabled = node.getAttribute('disabled') !== null
    if (type !== 'checkbox' || !disabled) {
      if (typeof node.remove === 'function') node.remove()
      return
    }
    for (const attr of STRIP_INPUT_ATTRS) removeAttr(node, attr)
    return
  }
  for (const attr of STRIP_ATTRS) removeAttr(node, attr)
  const src = node.getAttribute('src')
  if (src !== null && !isSafeMarkdownResourceUrl(src)) removeAttr(node, 'src')
  if (tag === 'A') {
    const href = node.getAttribute('href') || ''
    if (/^https?:/i.test(href)) {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    }
  }
}
