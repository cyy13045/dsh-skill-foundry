# dsh-skill-foundry · 技能工坊 / Skill Foundry

> Turn reusable experience into skills. Read them with AI, then ship with confidence.

**English** · [简体中文](README.zh.md) · [Security](SECURITY.md) · [Authoring guide](docs/authoring-guide.en.md)

Skill Foundry is a local-first workbench for **Agent Skills in DeepSeek Harness (DSH)**. It appears as a native **技能工坊** entry in the DSH sidebar and manages the ordinary user skills in `$DSH_HOME/skills`. No separate app, account, or cloud sync.

![Skill Foundry editor running inside DSH Desktop 0.3.0-rc.5 on Windows](docs/images/editor.png)

*Real screenshot from the Windows acceptance run. The demo draft shown was removed after testing.*

## What it does

- **One native library** — browse, search, tag, favorite and bulk-select skills from the native user folder and read-only DSH sources. Copy an entry to a draft; read-only sources are never edited in place.
- **Safe authoring** — create from a portable template, edit metadata and Markdown with preview, add attachments, save snapshots, compare version diffs and roll back. Validation catches structural errors, unsafe paths, broken references and common secret patterns before publishing.
- **Draft-first release** — saving a draft and publishing/enabling it are separate actions. Publishing replacement, enable/disable and deletion are explicit human decisions. Disabling moves a skill out of DSH discovery without rewriting its contents; enabling moves it back.
- **Ask AI on any skill** — every row and detail view has an **Ask AI** action, including read-only skills. One click returns a grounded explanation with separate sections for purpose, triggers, workflow, inputs/outputs, external actions, risks/uncertainties and evidence. Follow-up questions stay in the same drawer. A separate **AI review** checks a skill against practical authoring and safety criteria; it is advisory only and never auto-runs.
- **Sharing and recovery** — export a single published skill as a ZIP, import skill ZIPs as drafts, export the whole local library, preview restore item by item, and choose **keep / replace / rename** for conflicts. Replacements first go through the recycle bin and an automatic pre-restore backup. Invalid archived skills are isolated as drafts instead of becoming active.
- **Fits the desktop** — complete 简体中文 and English interfaces, light/dark theme through DSH theme variables, keyboard support and responsive layout.

## Requirements and tested scope

| | Status |
|---|---|
| **DSH Desktop 0.3.0-rc.5 · Windows · local user profile** | **Tested live**: plugin loaded, sidebar UI rendered, create draft → publish → disable → enable → recycle bin → permanent delete, native discovery updates, AI explanation + follow-up with the configured model, 31 automated tests. |
| DSH 0.2.x or older | Not supported by this release (`engines.dsh: ^0.3.0-rc.5`). |
| macOS / Linux | Designed with Node and standard web APIs, but **not run on those platforms** in this release. |
| Full automated browser click-through, every modal and every restore scenario in the UI | Not all covered end-to-end. Core domain/security/RPC behavior is covered by automated tests; see [Architecture](docs/ARCHITECTURE.md). |

## Install

Download `dsh-skill-foundry-0.1.0.tgz` and `SHA256SUMS.txt` from [Releases](https://github.com/cyy13045/dsh-skill-foundry/releases/latest). The tarball is a DSH plugin bundle; Node is only needed to build from source.

1. Verify the checksum (PowerShell): `Get-FileHash .\dsh-skill-foundry-0.1.0.tgz -Algorithm SHA256`; compare with `SHA256SUMS.txt`.
2. Install the tarball into the **desktop** profile with DSH's plugin mechanism, for example from a shell where the matching DSH CLI is available:

   ```sh
   dsh plugin --profile desktop add ./dsh-skill-foundry-0.1.0.tgz
   ```

   Or use your DSH build's plugin installation UI with the extracted package directory/tarball. The release is also a standard npm package layout, but **it is not published on npm**.
3. Reload the Desktop app. Open **技能工坊** in the left sidebar. The workbench says “仅保存在此设备”.

> **Installation note from this release's build environment:** the in-app installer failed before touching this package because its bundled pnpm path was missing (`E:\DeepSeek\resources\runtime\primary-runtime\dependencies\pnpm\bin\pnpm.mjs`, `MODULE_NOT_FOUND`). Acceptance was therefore run through a reversible local profile dependency (`link:H:/ab/dsh-skill-foundry`) and a manual `include:skill-foundry` enable. We did not pretend the in-app installer had succeeded. If your DSH reports the same missing pnpm file, repair/reinstall DSH first, then retry the tarball install.

### Upgrade and uninstall

Install the newer tarball over the old version and reload. Uninstall through the same DSH plugin mechanism (for example `dsh plugin --profile desktop remove dsh-skill-foundry`). Uninstalling the plugin does **not** erase active native skills in `$DSH_HOME/skills`; your Skill Foundry data under `$DSH_HOME/skill-foundry` also stays until you remove it yourself. Back up first.

## Quick tour

1. **Browse / filter / select.** Use the left rail for enabled, draft, disabled, read-only, favorites and recycle bin. Search or tags clear the current selection so batch actions never apply to a hidden skill. The bulk bar supports favorite, tagging, enable/disable and delete.
2. **Create.** Choose a template, edit the required metadata (`name`, `description`) and body, optionally attach files under `references/`, `scripts/` or `assets/`. Save as a draft; it stays invisible to DSH until published. You can also create directly as enabled from the template.
3. **Read with AI.** Click **问 AI / Ask AI** on a row or **AI 解读技能** in the detail header. Expand **What is sent to AI** to inspect the default package manifest and optional text attachments. The answer separates claims from verified evidence. Ask further questions in the input at the bottom. Close with Esc or the close button.
4. **Review and release.** **AI 审查** produces advisory findings. Human save updates active files and snapshots the prior version. Publishing a draft checks errors/warnings; warnings need explicit confirmation. Name conflicts ask before replacing. View old versions in **版本 / Versions**, compare with the current body, and roll back.
5. **Share.** **Export** on a published skill downloads a standards-shaped `<name>/SKILL.md` ZIP with its non-sensitive files. **Import** accepts skill ZIPs (always as drafts) or a Skill Foundry full backup (preview first).
6. **Restore a full backup.** After reviewing the per-item states and conflicts, choose **keep**, **replace** (when allowed) or **rename** (`<name>-restored`). A full local backup is created first. Skips/renames/replacements are reported. Items with blocking validation errors are shown and restored as drafts; untracked path collisions and multi-collisions offer only keep/rename.

## On-disk layout

DSH's native user skills stay where DSH already expects them:

```text
$DSH_HOME/
  skills/                         native user skills; active skills DSH can discover
  skill-foundry/
    state.json                    tags, favorites, state index, model preference
    drafts/<id>/                  unpublished drafts (outside DSH discovery)
    disabled/<id>/                disabled skills; contents untouched
    trash/<id>/                   recycle bin
    versions/<id>/<snapshot>/     file snapshots with metadata
    backups/<timestamp>/          automatic and manual full backups
```

DSH community/plugin and project skills are read-only sources, not copied into `skills/` by this plugin. A full backup stores skill contents, state metadata, tags/favorites and version history; treat it as potentially sensitive because user-managed attachments may contain private material.

## AI and privacy boundaries

- Skill Foundry is **local-first** and has no accounts, telemetry, cloud sync or marketplace. Your DSH profile stores the plugin's model preference.
- AI calls reuse **the model you already configured in DSH** through DSH's model service. Requests still consume that provider's quota and are subject to its data policy. No extra API key is requested or stored by Skill Foundry.
- Default explanation/review context: `SKILL.md` plus a file manifest. Secret-like values in the body are redacted using conservative pattern matching; binary and sensitive-named optional files are skipped. Additional text files are sent only when you select them. Pattern redaction is a safeguard, **not a guarantee** that every secret is found. Inspect what will be sent before adding sensitive material.
- AI reports are untrusted model output rendered after HTML sanitization. They can be wrong or incomplete. They never publish, enable, disable or delete a skill on their own.
- The 11 `skill_foundry_*` AI tools expose library operations inside DSH conversations. AI-originated writes are restricted to drafts. Publish, enable/disable and delete require explicit confirmation from a human in the active parent conversation; a subagent, missing answerer, denial or changed package fails closed. Confirmation binds the whole draft package, not just `SKILL.md`.
- Validation and heuristic redaction reduce common mistakes; they do not prove a skill is safe, and Skill Foundry does not execute skill scripts.

See [SECURITY.md](SECURITY.md) for reporting and the detailed trust model.

## Development

```sh
npm ci
npm run build          # esbuild host + browser client bundles into dist/
npm test               # node --test; no network needed
node scripts/sync-assets.mjs  # regenerate templates/ and docs/authoring-guide.*.md
npm pack               # prepack builds, then creates the install tarball
```

Requirements for source builds: Node.js 22+ on Windows. Runtime dependencies are `yaml` and `fflate`; browser libraries are bundled into the client. Source layout and boundaries are described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Contributions: [CONTRIBUTING.md](CONTRIBUTING.md). Changes: [CHANGELOG.md](CHANGELOG.md).

### Agent Skills standard vs DSH

The starter template and [authoring guide](docs/authoring-guide.en.md) follow the portable Agent Skills concepts: one directory with a required root `SKILL.md`, YAML frontmatter, lowercase kebab-case `name` matching the directory, a concise trigger-oriented `description`, Markdown instructions and optional progressive-disclosure files. `templates/skill-template/SKILL.md` is generated from the same canonical template shown in the UI.

DSH specifics are kept at the integration boundary: native discovery directory, model/tool quotas, slash/manual invocation and plugin APIs. The portable template deliberately contains no DSH-only invocation flags; the workbench may round-trip extra frontmatter fields already present in a skill. See DSH's own documentation for fields that affect DSH runtime behavior. DSH 0.3.x compatibility text in the template is a reusable prompt, not a guarantee that a skill works on every runtime.

## License

[MIT](LICENSE). Third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
