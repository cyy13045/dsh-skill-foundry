import { build } from 'esbuild'
import { mkdir, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
await rm(dist, { recursive: true, force: true })
await mkdir(dist, { recursive: true })

await build({
  entryPoints: [path.join(root, 'src/host/index.js')],
  outfile: path.join(dist, 'index.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // Keep the two pure-JS runtime dependencies external: they are declared in
  // package.json and installed with the bundle. Bundling CommonJS packages into
  // this ESM host entry produces esbuild's dynamic `require("process")` shim,
  // which DSH's ESM loader rejects.
  external: ['node:*', 'yaml', 'fflate'],
  legalComments: 'none',
  logLevel: 'info',
})

await build({
  entryPoints: [path.join(root, 'src/client/index.jsx')],
  outfile: path.join(dist, 'client-inner.js'),
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2022',
  jsx: 'automatic',
  external: ['react', 'react/jsx-runtime', 'react-dom'],
  loader: { '.css': 'text' },
  minify: true,
  legalComments: 'none',
  logLevel: 'info',
})

// DSH's Web loader hands each plugin a factory(require) whose exports are the
// client Cordis plugin. Keep React and jsx-runtime from the shell's shared
// module table; everything else is bundled here so the package is portable.
const { readFile, writeFile } = await import('node:fs/promises')
const inner = await readFile(path.join(dist, 'client-inner.js'), 'utf8')
const wrapped = [
  "window.__ModuleLoader__.load({",
  "  id: 'dsh-skill-foundry',",
  "  factory: (require) => {",
  "    var module = { exports: {} }; var exports = module.exports;",
  inner,
  "    return module.exports;",
  "  },",
  "});",
].join('\n')
await writeFile(path.join(dist, 'client.js'), wrapped)
await rm(path.join(dist, 'client-inner.js'))
