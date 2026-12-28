# Security policy · 安全策略

## Reporting a vulnerability

Please report suspected vulnerabilities privately using GitHub's **Report a vulnerability** form on the Security tab of [cyy13045/dsh-skill-foundry](https://github.com/cyy13045/dsh-skill-foundry/security/advisories/new). Include the release/commit, DSH version, steps to reproduce, and the minimum data needed. Do not open a public issue for an exploitable problem and do not include real API keys, private skills, or personal backup archives. This is a community release maintained on a best-effort basis; there is no paid response SLA. We aim to acknowledge a private report within a few days and coordinate disclosure after a fix is available.

Supported for security fixes: the latest 0.2.x release on DSH 0.4.x. Earlier DSH versions are outside this release.

## What the plugin protects

- The HTTP API is a loopback DSH web resource: only methods on `POST /api/skill-foundry/rpc` dispatch actions. It requires an authenticated **owner** principal, JSON content type, same-origin Origin/Host and rejects `Sec-Fetch-Site: cross-site`. The handler checks these before domain work. Request bodies are bounded to 64 MiB. It is not intended to be exposed through a proxy or shared origin.
- Skill files and archives: paths are relative, traverse checks reject absolute/`..`/drive/colon names, archive extraction is in memory with entry, expansion and size limits, duplicate paths after Unicode NFC/case folding are rejected (including GitHub candidates, backups and managed writes), and known symlink/junction escapes are rejected when reading or writing managed files. Skill snapshots do not follow symlinks and skip `.git`, `node_modules`, symlinks and oversized files. Rollback reconciles managed files in place to preserve skipped local data.
- Publication: replacing an existing skill preflights both directory and flat target names before moving the old skill. Failed writes attempt to return the old skill. Restore preview detects logical-name and path collisions, refuses untracked or ambiguous replace, and writes a complete pre-restore backup first. Backup items that fail blocking validation are quarantined as drafts.
- Human decisions: ordinary UI calls are made by the owner directly. In the AI tool surface, create/update may touch only drafts. Publish, enable/disable and recycle/permanent delete require the live parent conversation's `userQuestions` approval. A tool call from a subagent, denied approval, absent answerer or aborted request fails closed. Confirmation binds the reviewed content/package hashes inside the serialized operation queue, so a concurrent file change or changed replace target invalidates approval; store and GitHub auto-enablement bind the imported archive snapshot. These are guardrails against accidental or prompt-induced self-approval, not a substitute for reading what you approve.
- Store trust is an explicit per-URL setting controlled by the owner in the workbench. A trusted store bypasses manual draft publishing, not archive digest checks, blocking validation errors or name-conflict protection. Automatic AI review is a separate opt-in setting; its model call has no tools and any non-pass, malformed or failed result stays a draft.
- AI data: review/explanation starts from the configured DSH model. The server selects the context, skips sensitive-named and binary optional files (including common credential filenames), redacts secret-like values, wraps untrusted skill text with nonce markers, and calls the model without tools. AI read/search/list tool results also pass through redaction. Rendered model output is sanitized before insertion as HTML; it is never executed.
- Markdown rendering: untrusted model, store and share Markdown is sanitized with `<style>`, inline `style` attributes, forms/controls, embedded media and remote resource attributes removed. Only inline raster `data:` images are allowed, and external links open in a new tab with `noopener noreferrer`. Store/share metadata is type-normalized before rendering.

## Limits you should understand

**Validation is not a security audit.** Structural checks, secret-pattern redaction, attachment warnings and AI review can miss malicious instructions, encoded/obfuscated secrets, prompt injection, or dangerous scripts. A warning acknowledgement or successful validation does not certify safety. Skill Foundry never executes skill scripts, but DSH or another agent may act on a published skill's instructions. Read skills before enabling them, especially material from other people.

**AI follows the provider's policy.** Asking AI sends selected skill text to the model configured in your DSH. Secrets that do not match a pattern can leave the machine. Inspect the “What is sent to AI” panel before selecting additional files. AI outputs can be misleading or wrong and are presented as advisory.

**Local files are your responsibility.** The plugin runs with your DSH profile's filesystem access and manages native user skills; filesystem controls are not an operating-system sandbox. Keep OS and DSH up to date, restrict access to your profile and skill backups, and remember that a full backup may include sensitive attachments. Manually deleting files under `$DSH_HOME/skills` or `$DSH_HOME/skill-foundry` can desynchronize state; take a full backup first.

**Tested scope.** Windows with DSH Desktop 0.4.0-rc.1 and the local desktop profile was exercised. macOS/Linux path handling and other DSH hosts are not claimed as verified by this release.

## Dependency and disclosure hygiene

Runtime packages are pinned in `package-lock.json`; third-party licenses are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). No credentials, telemetry endpoints, remote code loading, or cloud sync are included. Report dependency advisories through the same private channel if Skill Foundry's use is affected.
