# Changelog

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

