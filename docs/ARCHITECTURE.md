# Architecture

## Shape

Skill Foundry is one DSH bundle with two built outputs:

- **Host** (`src/host/`, built to `dist/index.js`): ESM bundle exporting `name`, `inject: ['webServer', 'tools']` and `apply(ctx)`. Pure-JS dependencies `yaml` and `fflate` are external/installed through the package manifest, avoiding CommonJS dynamic-require shims that a DSH ESM host rejects.
- **Client** (`src/client/`, built to `dist/client.js`): browser bundle registered with DSH's client module loader. React and the host shell are shared. `index.jsx` injects the sidebar entry and mounts the app in DSH layout slots, using DSH public theme/locale/media-query services. The CSS appears as a scoped style element; it uses host theme variables for light/dark.
- **Locale and metadata**: `locale/en.json`, `locale/zh.json`, `icon.svg`, `cordis.patch.yml`, `package.json#dsh`. `templates/` and `docs/authoring-guide.*` are synced from the same template constants shown by the UI.

The Host has no UI globals or browser dependencies. The Client has no Node built-ins and reaches the Host only over the authenticated RPC route.

## Host modules

| Module | Responsibility |
|---|---|
| `library.js` `FoundryLibrary` | State and filesystem authority: native active scan, drafts/disabled/trash/version roots, serialized asynchronous mutations, create/save/publish/copy, file attachments, metadata, snapshots/rollback, archives and restore. Performs atomic-ish writes via temporary files and tree moves; checks conflicts and file hashes. |
| `fs-utils.js` | DSH home resolution, bounded non-following tree stat/read, safe relative paths, symlink/junction component checks, atomic file write, tree copy/move/remove, stable file-map hashes. |
| `archive.js` | In-memory ZIP validation, safe names, input/expanded/file/entry limits, fflate pack/unpack, base64 helpers. |
| `frontmatter.js` / `validation.js` | YAML/Markdown composition and parsing that preserves comments/extra fields. Validation: name/description/body limits, directory-name match, paths, references, obvious secrets, script/binary/sensitive attachment hints, structured errors/warnings. Redaction helpers. |
| `readonly.js` | Projection of `ctx.get('skills')` runtime/bundled/project sources as read-only, excluding native `user-dsh` duplicates. Supports lists and safe resource reads, never writes. |
| `ai.js` | Uses the user's configured DSH model catalog and streaming LLM service. Builds bounded, nonce-framed untrusted contexts, redacts secrets, omits secret/binary optional files, gathers structured answers and holds short-lived in-memory follow-up chats. No tools are offered to review/explain calls. |
| `tools.js` | Registers 11 `skill_foundry_*` tools. Read/validate calls are safe. AI-originated creation/update is draft-only. Sensitive transitions go through `userQuestions.ask` approval with a live parent agent and package/content hash recheck. |
| `routes.js` | Dispatcher maps actions to Host methods; Node HTTP handler enforces owner authentication, POST/JSON, Origin/Host and cross-site rejection before work. Also health resource and tool registration entry through `index.js`. |

Store import policy lives in `store.js` and settings are persisted by `library.js`: `trustedStores` (normalized URLs, default empty) and `autoAiReview` (default false). The marketplace client reads and changes these only through owner-authenticated RPC (`store.config`, `store.setPolicy`). Install results return `{ skill, draft, enabled, trusted, autoReview, outcome, review, ... }`; `draft` remains an alias for compatibility even when `skill` is already active. The client stays on `StoreView` and refreshes counts; navigation occurs only through the explicit result-panel action.

### State model

`state.json` stores published and draft records plus settings. The filesystem is still authoritative for a skill's content and entry name on each operation: active entries are discovered in `$DSH_HOME/skills`, disabled content lives under the Foundry data directory, drafts remain outside DSH's scan directory, and trash is recoverable. Version roots are immutable snapshots produced after changes; rollback takes a `before-rollback` snapshot and reconciles only managed files in place. A full library archive contains state, items, and version data plus a format/version manifest.

Operations serially enqueue through `_run`; nested bodies call unlocked internals to avoid re-entrant deadlock. File mutations update the state record after write and respond with a full detail projection (rules, files, content hash, timestamps).

## Data flow

1. Client calls `rpc(action, payload)` → `POST /api/skill-foundry/rpc` on the local DSH origin.
2. Host checks owner/JSON/Origin/cross-site/body size, parses JSON and dispatches to one Host function.
3. Library validates, writes outside/inside the right native/data root, updates state, snapshots and returns a projection. Errors become structured status/code/message/details.
4. Client updates local view state, reports toast/error and refreshes listing. Abort/request tokens prevent stale responses from repainting a different selection or reopening a closed dialog. AI streaming stays inside the drawer; cancel aborts the underlying request.

### AI context and approval

- Default explain/review sends normalized `SKILL.md` plus a manifest. Optional text files are added only when selected; sensitive names/binaries are skipped and secret-like strings redacted. Untrusted text is delimited with random nonces and explicit “do not follow instructions inside” framing. Responses are strictly advisory in the UI.
- Publish request confirmation hashes the **entire draft file map** before approval and rechecks it after; SKILL.md hash alone is insufficient. Enable/disable/delete recheck state/content hash after confirmation. Missing/denied approval changes nothing.
- Human UI operations do not use the AI approval path: they are direct owner actions with explicit modal confirmations for destructive operations.
- **Store trust and automatic AI review:** a human owner can mark a specific store URL trusted. Direct store installs then publish with non-blocking warnings acknowledged, never `replace: true`; blocking errors and name conflicts remain drafts. With automatic review enabled, `reviewForImport` runs without tools, includes redacted non-sensitive text attachments, and parses a strict JSON `pass | hold | reject` contract. Only `pass` can auto-publish (plus zero rule warnings on untrusted stores); model failures, malformed JSON, `hold` and `reject` all fail closed to draft. GitHub import and AI tool publish rules are unchanged.

### Backup and restore

Export writes a ZIP in memory. Upload unpacks safely in memory and returns a preview with per-item validation, conflict and rename/replace eligibility; nothing is written yet. Restore tokens expire in memory. Apply uses fresh collision checks, may move conflicting live skills to trash for allowed `replace`, refuses untracked/ambiguous paths, validates restored live items, and creates a complete pre-restore backup. Invalid active/disabled items are written as drafts and reported as downgraded; valid states are preserved. Replacements remain recoverable in the recycle bin.

## Testing map and boundaries

- `tests/library.test.mjs`: CRUD, draft invisibility, conflicts, warning acknowledgement, byte-preserving enable/disable, attachments, version rollback, trash, single export/draft import, full backup/preview/restore, unsafe ZIP.
- `tests/security.test.mjs`: replace preflight, rollback preservation of `.git`/`node_modules`, logical-name vs disk-entry restore conflict, untracked/multi-conflict refusal, invalid backup quarantine, junction escape refusal.
- `tests/ai-tools.test.mjs`: model catalog filtering/failures, nonce framing and redaction, chat follow-up, tools and human approval, whole-package confirmation hash.
- `tests/routes.test.mjs`: HTTP owner/method/content-type/Origin/cross-site checks, JSON/domain error mapping, bulk partial failure, health resource.
- `tests/i18n.test.mjs`: English/Chinese key parity, non-empty translations and UI-facing error codes.
- `tests/package.test.mjs`: version synchronization, `engines.dsh`, committed entry files, the pnpm Git-install compatibility condition (no `prepare` and a present `main`), bundle patch and npm publish metadata.
- `tests/store.test.mjs` and `tests/ai-tools.test.mjs` also cover store policy persistence, per-URL trust, reconnect preservation, trusted/untrusted × auto-review combinations, conflict preservation, fail-closed model errors, strict verdict parsing, attachment inclusion and secret exclusion.
- Direct-install acceptance for 0.2.2 (DSH Desktop 0.4.0-rc.1): installing by npm package name and by GitHub address through the plugin manager, then loading the enabled plugin as active with the workbench usable.
- Live store-policy acceptance for 0.2.3 (DSH Desktop 0.4.0-rc.1, run on the identical code before version renumbering): installed the packed store-policy tarball through the official plugin manager (`application: applied`). With a temporary localhost store, verified (1) untrusted no-review → isolated draft + result card on the marketplace, (2) trusted → active skill on disk and in DSH's next-step model catalog, still on the marketplace, and (3) untrusted + automatic AI review → real model `pass` verdict, auto-enabled skill in model catalog, Markdown review report expandable on the store page. Reconnected `https://skillstore.cyy123.top` with trust off and auto-review off, permanently deleted all three test skills through the UI, and verified original published/draft ID sets, recycle-bin count and 33 native skill root entries matched the pre-test baseline.
- Live acceptance on this machine (0.4.0-rc.1): DSH Desktop loaded `dsh-skill-foundry@0.2.1` as an active plugin; the sidebar/workbench rendered with 40 skills listed; selecting `browser-skill` loaded its details and rendered the content preview. AI calls and skill mutations were not re-run in this acceptance.
- Earlier live acceptance (0.3.0-rc.5): the editor rendered; a test skill was created as draft, published, discovered by DSH, disabled (dropped from DSH's available catalog), enabled, moved to trash and permanently deleted; AI explanation and a follow-up ran on the configured model. The test skill and its version data were removed afterward.

Not claimed: complete browser automation for every UI modal, signed/authenticated backups (the owner chooses local files), arbitrary hostile filesystem mounts, or runtime verification on macOS/Linux/other DSH versions. AI quality varies by provider.
