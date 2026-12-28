# Changelog

## 0.2.4 — 2026-12-28

Security release. Fixes issues found in a full audit of the Host, client and build paths; feature behavior is unchanged.

### Security

- **Archive path collisions (High)** — archives, GitHub candidates, backups and managed writes reject duplicate paths after Unicode NFC and case folding, preventing Windows preview/write content smuggling (`SKILL.md` vs `skill.md`).
- **Approval TOCTOU (High)** — publish, enable, disable, delete and store/GitHub auto-enable operations re-check expected content/package hashes inside the serialized queue; changes during confirmation fail closed.
- **Store trust policy (Medium)** — store installs re-read trust and AI-review settings after network and model work; revoking trust or switching stores mid-flight keeps the result as a draft.
- **Backup, restore and credential handling (Medium)** — `restoreTrash` validates before restoring active; credential filenames such as `credentials`, `.aws/credentials`, `.pgpass`, `.htpasswd`, `id_ecdsa` and `.p8/.ppk` are flagged and excluded from AI context; malformed backup state fails closed; restore rename keeps the 64-character limit.
- **AI context and tool redaction (Medium/Low)** — descriptions, skill names, tags, file paths and validation fields are redacted before model/tool output; cyclic YAML aliases are rejected instead of producing cyclic objects.
- **Markdown rendering (High/Medium)** — untrusted Markdown no longer renders `<style>`, inline `style` attributes, forms/controls, embedded media or remote image sources; only inline raster data images are allowed and external links open with `noopener noreferrer`. Store/share JSON rendering is defensive against malformed fields.
- **Dependencies** — `dompurify` 3.5.2, `fflate` 0.8.4, `yaml` 2.9.1 and `diff` 8.0.4; `npm audit` reports 0 vulnerabilities.

### Verification

- `npm run check`: build succeeds and **92 / 92** automated tests pass, including 18 Host security regressions and 8 client Markdown/JSON regressions.
- No live DSH Desktop acceptance was re-run for this patch release; the live store-import acceptance recorded below was performed on 0.2.3, whose feature behavior is unchanged.

## 0.2.3 — 2026-12-28

Store imports now follow per-store trust and optional automatic AI review, and never force navigation away from the marketplace.

### Added

- **Per-store trust setting** — saved by normalized store URL. A trusted store publishes and enables clean imports directly without a manual publish step. Blocking rule errors and name conflicts stay drafts and never replace existing skills automatically.
- **Automatic AI review setting** — optional on store imports. It uses the selected DSH model with no tools, includes non-sensitive text attachments with secret/binary filtering, and requires a strict `pass` verdict. Untrusted stores also require zero rule warnings before automatic enablement; trusted stores allow non-blocking warnings. Held, rejected, malformed or failed reviews remain unenabled drafts with the result and report shown in place.

### Changed

- **No forced draft-page navigation** — untrusted imports without auto review remain drafts in the library, and every store install result appears in a panel on the marketplace page. The user jumps to the skill only by clicking **View skill**.
- Disconnecting or reconnecting a store without changing its trust checkbox preserves previously saved trust.

### Verification

- 66 automated tests passing, including policy combinations, reconnect behavior, conflict protection, model failure fallback, attachment context, strict JSON parsing and RPC policy routing.
- Live DSH Desktop 0.4.0-rc.1 acceptance with a temporary localhost store and the configured DSH model: untrusted import saved a draft and stayed on the marketplace; trusted import enabled immediately and entered DSH's available skill catalog; untrusted automatic AI review returned `pass`, enabled the skill and rendered the full Markdown report on the store page. Test skills were permanently deleted and the original store, 33 native entries and settings were restored.

## 0.2.2 — 2026-12-28

Direct installation from DSH's **Plugins → Add plugin** dialog using either the npm package name or the GitHub repository address.

### Added

- **npm publishing metadata** — `publishConfig` publishes publicly to `https://registry.npmjs.org/`, and `prepublishOnly` runs the full build and test check before publishing.
- **Installability regression test** — `tests/package.test.mjs` keeps the version in `package.json`, `package-lock.json` and the Host health route in sync and checks the entry files, bundle patch, publish metadata and published file list.

### Fixed

- **GitHub address installation failed before unpacking** — pnpm 11 treats a Git dependency with a prepublish script (`prepack`) as requiring an unapproved build when the package has no resolvable `main` entry. The package now declares `"main": "./dist/index.js"` alongside its committed build output, so pnpm installs the GitHub source without running build scripts or requiring `allowBuilds`.

### Verification

- Main plugin: 59 automated tests passing, including the package metadata checks.
- Live DSH Desktop 0.4.0-rc.1 acceptance: installing from the GitHub address and from the npm package name, with the enabled plugin loaded as active and the workbench usable.
- npm package and GitHub release checksum are published as version 0.2.2.

## 0.2.1 — 2026-12-28

Compatibility release for DeepSeek Harness (DSH) Desktop 0.4.0-rc.1.

### Fixed

- **Structured approval prompts on DSH 0.4.0-rc.1** — `userQuestions` approval intents now use the per-field localized `display` shape (`display.question.en/zh`, `display.detail.en/zh`) instead of the removed per-locale shape. Tool-initiated publish approval uses the corrected payload, with regression assertions on the request shape.

### Changed

- `engines.dsh` is now `^0.4.0-rc.1`; plugin version is `0.2.1`.
- Compatibility documentation, authoring guides, template and in-app hints now target DSH 0.4.x.

### Verification

- Main plugin: 58 automated tests passing, including the new approval-display assertions.
- Live DSH Desktop 0.4.0-rc.1 acceptance: plugin accepted and active in the desktop profile; the Skill Foundry workbench rendered 40 skills, and selecting `browser-skill` loaded its details and content preview through the Host API. No skills were modified and AI calls were not re-run.
- Tarball checksum is published in `SHA256SUMS.txt` with the GitHub release.

## 0.2.0 — 2026-12-26

Second release: the four Skill Foundry extensions (Chinese one-line descriptions, an opt-in skill marketplace, fixed-version share links, and GitHub one-click import with source updates).

### Added

- **Chinese one-line descriptions** — single-skill preview/edit/accept and batch flow (max 20, serial, skip existing Chinese, per-item accept/reject); replacing `description` is validation-checked and snapshotted, so the old text stays in version history. Drafts now have snapshots and rollback too.
- **Skill marketplace** — configure a current store URL in the workbench, browse/search/filter/sort with cursor pagination, preview metadata, and install a fixed version as an isolated draft. Store credentials and accounts never enter the plugin.
- **Fixed-version share links** — paste a share link to preview the exact version, digest, license and availability; cross-store links require an explicit store-switch confirmation; import always lands in a draft.
- **GitHub one-click import** — paste a public repository; the commit is pinned and a dedicated DSH session is opened (or prefilled honestly when the optional session service is unavailable). Inspect candidates, make a structured per-item selection, and import only the chosen folders with source provenance. Selected zero-warning skills may be enabled under that explicit authorization; every warning needs a second human confirmation in the conversation.
- **Shared manual update checks** — Store and GitHub sources support “check for updates” with local-edit protection: clean skills update with a before-update snapshot; locally edited skills are never overwritten and the remote version is saved as a separate draft. Adding unknown-license and binary-attachment warnings, plus new source metadata and locale strings.
- Reference protocol v1 store (separate repository) with catalogue, accounts, review, immutable versions, share links, landing pages, moderation and audit.

### Fixed

- Removed an accidental self-dependency on the previous release tarball from `package.json`; dependency metadata is clean again.

### Verification

- Main plugin: 58 automated tests passing (up from 31), including Chinese-description, store, share, GitHub authorization and update-protection suites.
- Live DSH Desktop 0.3.0-rc.5 acceptance: Chinese description single/batch, store connect → browse → install draft → update protection, share-link preview/import, GitHub one-click session → structured selection → warning gate. All temporary skills were removed afterwards.
- Reference store (separate `dsh-skill-foundry-store` repository): 36 automated tests passing — protocol, accounts/invites, SMTP email verification/reset, review/immutability/licensing, share links and landing pages, reports/governance/audit, quotas, Docker contract and SQLite+blob backup/restore.

## 0.1.0 — 2026-12-25

First public release of the installable DSH plugin bundle. Windows / DSH Desktop 0.3.0-rc.5 acceptance; macOS and Linux are designed for but not runtime-tested.

### Added

- Native DSH sidebar entry “技能工坊 / Skill Foundry” with bilingual full workbench.
- Local native `$DSH_HOME/skills` library plus read-only community/plugin/project sources and copy-to-draft.
- Human draft/active editing, live validation, attachments, preview, version snapshots/diffs/rollback, enable/disable by moving without editing, recycle bin and favorites/tags.
- AI explanation on every skill with structured sections, evidence/uncertainty separation, follow-ups, optional text context and model selection from the existing DSH catalog; AI review.
- Eleven DSH-facing `skill_foundry_*` tools; draft-only AI writes and human-confirmed publish/enable/disable/delete.
- Single-skill portable ZIP export, draft-only skill ZIP import, full backup and conflict-aware restore (keep/replace/rename) with automatic local backup.
- Hardening after independent code audit: whole-package approval hash, redaction in AI read/search/list, symlink/junction traversal rejection, safe in-place rollback preserving ignored files, replace preflight/rollback, archive validation, restore name/path conflict handling and draft quarantine for invalid backup skills.
- English and Simplified Chinese docs, portable template + authoring guides, security policy and tests.

### Known limitations

- In-app installation could not be completed on the acceptance machine because the DSH-bundled pnpm entry was absent; the plugin was verified through a reversible local profile link. See the installation note in the READMEs.
- No skill marketplace, cloud/account sync, secret vault, script execution sandbox, or guarantee that pattern checks find every secret. AI quality depends on the configured model and provider quota.
- Not every dialog or archive scenario was exercised in the desktop UI; domain, security and RPC boundaries are covered by the automated suite.
