import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import test from 'node:test'
import { en, zh } from '../src/client/i18n.js'

test('English and Chinese dictionaries expose the same non-empty keys', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
  for (const key of Object.keys(en)) {
    assert.equal(typeof en[key], 'string', `en.${key}`)
    assert.equal(typeof zh[key], 'string', `zh.${key}`)
    assert.notEqual(en[key].trim(), '', `en.${key}`)
    assert.notEqual(zh[key].trim(), '', `zh.${key}`)
  }
})

test('UI-facing domain error codes have localized messages', () => {
  const uiErrors = ['READ_ONLY_STATE', 'NOT_ACTIVE', 'NOT_DISABLED', 'NOT_DRAFT', 'NOT_PUBLISHED', 'NOT_TRASHED', 'VERSION_NOT_FOUND', 'RESTORE_CONFLICT', 'TAG_REQUIRED', 'MODEL_INVALID']
  for (const code of uiErrors) {
    assert.ok(en[`error.${code}`], `missing en error.${code}`)
    assert.ok(zh[`error.${code}`], `missing zh error.${code}`)
  }
})

test('client source only uses literal translation keys defined in both languages', async () => {
  const dir = new URL('../src/client/', import.meta.url)
  for (const name of await fs.readdir(dir)) {
    if (!name.endsWith('.jsx')) continue
    const source = await fs.readFile(new URL(name, dir), 'utf8')
    for (const match of source.matchAll(/\bt\(\s*['"]([^'"]+)['"]/g)) {
      assert.ok(Object.hasOwn(en, match[1]), `${name}: missing en ${match[1]}`)
      assert.ok(Object.hasOwn(zh, match[1]), `${name}: missing zh ${match[1]}`)
    }
  }
})
