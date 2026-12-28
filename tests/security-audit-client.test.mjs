import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  MARKDOWN_FORBIDDEN_ATTRS,
  MARKDOWN_FORBIDDEN_TAGS,
  MARKDOWN_SANITIZE_OPTIONS,
  hardenMarkdownNode,
  isSafeMarkdownResourceUrl,
} from '../src/client/markdown-policy.js'
import { asObjectList, asText, asTextList, localizedText, safeClassToken } from '../src/client/api.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (name) => readFileSync(path.join(root, name), 'utf8')

class FakeNode {
  constructor(tagName, attrs = {}) {
    this.tagName = tagName
    this.attrs = new Map(Object.entries(attrs))
    this.removed = false
  }
  getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null }
  setAttribute(name, value) { this.attrs.set(name, String(value)) }
  removeAttribute(name) { this.attrs.delete(name) }
  remove() { this.removed = true }
}

test('markdown sanitizer forbids CSS injection, in-app forms and eager media', () => {
  assert.deepEqual(MARKDOWN_SANITIZE_OPTIONS.USE_PROFILES, { html: true })
  assert.equal(MARKDOWN_SANITIZE_OPTIONS.FORBID_TAGS, MARKDOWN_FORBIDDEN_TAGS)
  assert.equal(MARKDOWN_SANITIZE_OPTIONS.FORBID_ATTR, MARKDOWN_FORBIDDEN_ATTRS)
  assert.equal(MARKDOWN_SANITIZE_OPTIONS.SANITIZE_NAMED_PROPS, true)
  assert.ok(Object.isFrozen(MARKDOWN_FORBIDDEN_TAGS))
  assert.ok(Object.isFrozen(MARKDOWN_FORBIDDEN_ATTRS))
  for (const tag of ['style', 'form', 'button', 'textarea', 'select', 'option', 'optgroup', 'fieldset', 'legend', 'label', 'dialog', 'template', 'marquee', 'blink', 'video', 'audio', 'source', 'track', 'picture']) {
    assert.ok(MARKDOWN_FORBIDDEN_TAGS.includes(tag), `tag ${tag} must be forbidden`)
  }
  for (const attr of ['style', 'srcset', 'poster', 'background', 'action', 'formaction', 'ping']) {
    assert.ok(MARKDOWN_FORBIDDEN_ATTRS.includes(attr), `attribute ${attr} must be forbidden`)
  }
})

test('markdown.jsx applies the hardened policy and hook to every render', () => {
  const source = read('src/client/markdown.jsx')
  assert.match(source, /from '\.\/markdown-policy\.js'/)
  assert.match(source, /addHook\('afterSanitizeAttributes', hardenMarkdownNode\)/)
  assert.match(source, /purifier\.sanitize\(html, MARKDOWN_SANITIZE_OPTIONS\)/)
  assert.doesNotMatch(source, /DOMPurify\.sanitize\(html, \{ USE_PROFILES: \{ html: true \} \}\)/)
})

test('external links keep noopener protection without weakening other link types', () => {
  const secure = new FakeNode('A', { href: 'HTTPS://example.com/path', target: '_blank', rel: 'opener' })
  hardenMarkdownNode(secure)
  assert.equal(secure.getAttribute('target'), '_blank')
  assert.equal(secure.getAttribute('rel'), 'noopener noreferrer')
  for (const href of ['/relative', 'mailto:user@example.com', '//example.com/path', 'javascript:alert(1)']) {
    const node = new FakeNode('A', { href, target: '_blank' })
    hardenMarkdownNode(node)
    assert.equal(node.getAttribute('target'), null, `target must not be added for ${href}`)
    assert.equal(node.getAttribute('rel'), null, `rel must not be added for ${href}`)
  }
})

test('CSS and resource-loading attributes are removed from rendered nodes', () => {
  const div = new FakeNode('DIV', { style: 'position:fixed;inset:0;z-index:99999', background: 'https://evil.example/x.png', poster: 'https://evil.example/p.png', srcset: 'https://evil.example/s.png 1x', action: 'https://evil.example/collect', formaction: 'https://evil.example/collect', ping: 'https://evil.example/ping' })
  hardenMarkdownNode(div)
  assert.deepEqual([...div.attrs.keys()], [])
})

test('image sources are limited to inline raster data URLs', () => {
  const safe = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  assert.equal(isSafeMarkdownResourceUrl(safe), true)
  assert.equal(isSafeMarkdownResourceUrl('  data:image/jpeg;base64,AAAA  '), true)
  for (const bad of ['https://evil.example/track.png', '//evil.example/track.png', '/api/track.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png,raw', 'javascript:alert(1)', '', null, undefined]) {
    assert.equal(isSafeMarkdownResourceUrl(bad), false, `must reject ${String(bad)}`)
  }
  const remote = new FakeNode('IMG', { src: 'https://evil.example/track.png', alt: 'pic' })
  hardenMarkdownNode(remote)
  assert.equal(remote.getAttribute('src'), null)
  assert.equal(remote.getAttribute('alt'), 'pic')
  const svg = new FakeNode('IMG', { src: 'data:image/svg+xml;base64,PHN2Zz4=' })
  hardenMarkdownNode(svg)
  assert.equal(svg.getAttribute('src'), null)
  const inline = new FakeNode('IMG', { src: safe, alt: 'ok' })
  hardenMarkdownNode(inline)
  assert.equal(inline.getAttribute('src'), safe)
})

test('only disabled task-list checkboxes survive as input elements', () => {
  for (const attrs of [{ type: 'password', name: 'pw' }, { type: 'text', name: 'q' }, { type: 'image', src: 'https://evil.example/track.png' }, { type: 'checkbox' }]) {
    const node = new FakeNode('INPUT', attrs)
    hardenMarkdownNode(node)
    assert.equal(node.removed, true, `input ${JSON.stringify(attrs)} must be removed`)
  }
  const task = new FakeNode('INPUT', { type: 'checkbox', checked: '', disabled: '', name: 'clobber', value: 'x', form: 'f', src: 'https://evil.example/track.png' })
  hardenMarkdownNode(task)
  assert.equal(task.removed, false)
  assert.equal(task.getAttribute('type'), 'checkbox')
  assert.equal(task.getAttribute('disabled'), '')
  assert.equal(task.getAttribute('checked'), '')
  for (const attr of ['name', 'value', 'form', 'src']) assert.equal(task.getAttribute(attr), null)
})

test('remote store/share JSON is coerced before rendering', () => {
  assert.equal(asText('ok'), 'ok')
  for (const bad of [{}, [], 42, null, undefined, true]) assert.equal(asText(bad), '')
  assert.deepEqual(asTextList(['a', 1, null, 'b', { x: 1 }]), ['a', 'b'])
  for (const bad of ['x', {}, null, undefined]) assert.deepEqual(asTextList(bad), [])
  assert.deepEqual(asObjectList([{ id: 'a' }, null, 'x', 4, [], { id: 'b' }]), [{ id: 'a' }, { id: 'b' }])
  for (const bad of ['x', {}, null, undefined]) assert.deepEqual(asObjectList(bad), [])
  assert.equal(safeClassToken('available'), 'available')
  assert.equal(safeClassToken('available sf-modal-backdrop'), 'availablesf-modal-backdrop')
  assert.equal(safeClassToken('available\" onmouseover=alert(1)'), 'availableonmouseoveralert1')
  assert.equal(safeClassToken({}), '')
  assert.deepEqual(localizedText({ name: 'fallback', description: 'desc', localized: { 'zh-CN': { name: { evil: true }, summary: ['x'] } } }, 'zh'), { name: 'fallback', summary: 'desc' })
  assert.deepEqual(localizedText({ name: 'fallback', localized: 'not-an-object' }, 'en'), { name: 'fallback', summary: '' })
  assert.deepEqual(localizedText({ localized: { en: 'bad', 'zh-CN': null }, name: 'n' }, 'zh'), { name: 'n', summary: '' })
  assert.deepEqual(localizedText({ name: 'n', description: 'd', localized: { en: { name: 'Local', summary: 'Local summary' } } }, 'en'), { name: 'Local', summary: 'Local summary' })
})

test('store and share views use the remote-data guards', () => {
  const store = read('src/client/StoreView.jsx')
  const share = read('src/client/ShareImportDialog.jsx')
  assert.match(store, /localizedText\(detail, locale\)/)
  assert.match(store, /asTextList\(detail\.tags\)/)
  assert.match(store, /asObjectList\(result\.items\)/)
  assert.match(store, /asObjectList\(detail\.versions\)/)
  assert.match(store, /asTextList\(item\.tags\)/)
  assert.match(store, /Object\.hasOwn\(OUTCOME_TITLE_KEY, result\.outcome\)/)
  assert.doesNotMatch(store, /item\.tags\?\.slice/)
  assert.match(share, /localizedText\(info\.skill, locale\)/)
  assert.match(share, /safeClassToken\(state\)/)
  assert.doesNotMatch(share, /is-\$\{info\.state\}/)
})
