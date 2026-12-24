# Third-party notices

Skill Foundry's own code and documentation are MIT-licensed (see `LICENSE`). It depends on the following packages. Their licenses apply to those components; consult each package for the complete text. Versions are pinned in `package.json` and `package-lock.json`.

| Package | Version | Use | License | Project |
|---|---:|---|---|---|
| `fflate` | 0.8.2 | ZIP reading/writing in Host and bundle | MIT | https://github.com/101arrowz/fflate |
| `yaml` | 2.8.1 | Frontmatter parse/stringify | ISC | https://github.com/eemeli/yaml |
| `marked` | 16.2.1 | Markdown rendering in Client | MIT | https://github.com/markedjs/marked |
| `dompurify` | 3.2.6 | HTML sanitization of rendered Markdown | MPL-2.0 OR Apache-2.0 | https://github.com/cure53/DOMPurify |
| `diff` | 8.0.2 | Version body diffs in Client | BSD-3-Clause | https://github.com/kpdecker/jsdiff |
| `esbuild` | 0.25.10 | Build-only bundler/minifier; build binary not shipped in plugin tarball | MIT | https://github.com/evanw/esbuild |

React and DSH host/client packages are resolved from the user's DSH runtime; they are not redistributed in this package. Node.js is used to run builds and the Host runtime and is not redistributed here. The DSH / DeepSeek name is used only to describe compatibility and integration; this is a community plugin, not an official DeepSeek product.

