import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (name) => readFileSync(path.join(root, name), 'utf8')

test('package metadata stays installable from npm and GitHub', () => {
  const pkg = JSON.parse(read('package.json'))
  const lock = JSON.parse(read('package-lock.json'))
  const routes = read('src/host/routes.js')

  assert.equal(pkg.name, 'dsh-skill-foundry')
  assert.equal(pkg.version, '0.2.3')
  assert.equal(lock.version, pkg.version)
  assert.equal(lock.packages[''].version, pkg.version)
  assert.match(routes, new RegExp(`PLUGIN_VERSION = '${pkg.version.replaceAll('.', '\\.')}'`))
  assert.equal(pkg.engines.dsh, '^0.4.0-rc.1')
  assert.equal(lock.packages[''].engines.dsh, pkg.engines.dsh)

  // pnpm builds a Git dependency when it declares "prepare", or when a
  // prepublish hook exists but the declared entry file is absent. Keeping the
  // committed entry present lets GitHub installs skip unapproved build scripts.
  assert.equal(pkg.scripts.prepare, undefined)
  assert.ok(pkg.main, 'package.json must declare a main entry for Git installs')
  assert.equal(existsSync(path.join(root, pkg.main)), true, `missing main entry: ${pkg.main}`)
  assert.equal(pkg.exports['.'], pkg.main)
  assert.equal(existsSync(path.join(root, pkg.exports['./client'])), true)
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(existsSync(path.join(root, pkg.dsh.bundle.patch)), true)

  assert.deepEqual(pkg.publishConfig, {
    registry: 'https://registry.npmjs.org/',
    access: 'public',
  })
  assert.match(pkg.scripts.prepublishOnly, /npm run check/)
  for (const required of ['dist', 'cordis.patch.yml', 'locale', 'templates', 'docs', 'README.md', 'LICENSE']) {
    assert.ok(pkg.files.includes(required), `files must include ${required}`)
  }
})
