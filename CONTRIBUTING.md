# Contributing

Thanks for improving Skill Foundry. Issues and focused pull requests are welcome in [cyy13045/dsh-skill-foundry](https://github.com/cyy13045/dsh-skill-foundry).

## Before changing code

- Read [ARCHITECTURE.md](docs/ARCHITECTURE.md) and [SECURITY.md](SECURITY.md).
- Use Node.js 22+ on Windows or a POSIX platform you can test. Run `npm ci`, `npm run build`, `npm test`.
- Never test against a real `$DSH_HOME` when a temporary directory will do. The unit tests use `fs.mkdtemp`; preserve that isolation. Do not commit personal skills, backups, logs, API keys or screenshots containing them.
- For a security vulnerability, do not open a public issue; follow [SECURITY.md](SECURITY.md).

## Change expectations

- Keep the host/client boundary: browser code uses RPC and public DSH client services only; file, archive, validation and AI policy stay in the Host.
- Human-only operations must not become autonomous AI tools. AI drafts stay isolated; publish/enable/disable/delete require live parent-conversation approval. New AI-facing content must be redacted and framed as untrusted data.
- Treat paths and archive entries as hostile. Do not follow symlinks/junctions into managed writes; bound ZIP expansion and request bodies. Preserve ignored local data during rollback.
- Add regression tests for bug fixes, especially archive/restore, confirmation/race and path handling. Update both `en` and `zh` dictionaries together and keep keys aligned.
- If the portable template changes, run `node scripts/sync-assets.mjs` and commit generated files. Update README/CHANGELOG when behavior or compatibility changes; be precise about tested versus designed platforms.
- Build before sending a change (`npm run build`). Dist is committed for the bundle release, but reviewers care about `src/` and tests. Avoid unrelated formatting churn.

## Pull requests

Describe the user outcome, risks, test commands and whether you ran real DSH desktop acceptance or only automated tests. Include screenshots only if scrubbed of personal skills, paths and account information. Maintainers may ask for a smaller change or a regression test before merging.

