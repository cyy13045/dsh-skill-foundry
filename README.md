<div align="center">

# Skill Foundry

**The local workbench for Agent Skills in DeepSeek Harness.**

<img src="assets/banner.webp" alt="Skill Foundry — the local workbench for Agent Skills in DeepSeek Harness" width="100%">

[![License: MIT](https://img.shields.io/badge/License-MIT-c9a15a.svg)](./LICENSE)
[![DSH: 0.4.0-rc.1](https://img.shields.io/badge/DSH-0.4.0--rc.1-c9a15a.svg)](#quick-start)

[English](README.md) · [简体中文](README.zh.md) · [Security](SECURITY.md) · [Architecture](docs/ARCHITECTURE.md)

</div>

---

## What is Skill Foundry?

Skill Foundry is a local-first, bilingual workbench for **Agent Skills in DeepSeek Harness (DSH)**. It appears as **技能工坊** in the DSH sidebar and turns your ordinary `$DSH_HOME/skills` folder into a place to write, understand, version and share skills — without leaving the app.

It is for people who already use skills or want to start: one place to turn a reusable workflow into a portable `SKILL.md`, check it before it reaches the model, and keep control of what DSH can discover.

## Why it exists

A skill is easy to write and surprisingly hard to trust. A folder of Markdown stays invisible until you open it; editing a live skill can break a working workflow; third-party skills ask you to believe their description before you have read the instructions.

Skill Foundry makes the lifecycle explicit: **draft → review → publish → snapshot → roll back**. AI helps you read and improve a skill, but it does not become the decision-maker. The library stays on your machine — no account, no cloud sync, no separate app.

## What you get

<img src="assets/features.webp" alt="From rough idea to trusted skill: write with guardrails, ask AI for evidence, share without losing control — shown with the real Skill Foundry editor in DSH" width="100%">

**Write with guardrails.** Start from a portable Agent Skills template, edit metadata and Markdown with a live preview, add reference files and validate before publishing. Save a draft that DSH cannot see yet. Every accepted change leaves a snapshot you can diff and roll back.

**Ask AI for evidence.** Every row and detail view has **Ask AI**, including read-only skills. One click returns a structured reading — what it does, when to use it, how it works, inputs and outputs, external actions, risks, uncertainties and the evidence behind them. Follow up in the same drawer. A separate **AI review** gives practical suggestions and stays advisory.

**Share without losing control.** Export one published skill as a portable ZIP. Import skill ZIPs as drafts. Back up and restore the whole library with per-item **keep / replace / rename** conflict decisions. Replacements go through the recycle bin after an automatic local backup; invalid archived skills are isolated as drafts, never silently activated.

**Describe and import with control.** Ask the current model for a Chinese one-line description — one skill or a batch of up to 20 — then review, edit and accept each candidate; the old description stays in version history. In the skill marketplace, mark individual store URLs as trusted for direct enablement without manual publishing, or enable automatic AI review. Untrusted imports also stay on the marketplace page with their outcome and review report; nothing jumps to a draft detail view unless you click **View skill**. Share links still preview fixed versions, and GitHub import pins a public commit and asks you to pick each skill in a structured question. Source provenance powers manual update checks, and local edits are never overwritten.

## How it works

Drafts live outside DSH discovery. Publishing checks errors and warnings; warnings need explicit confirmation. Disabling moves a skill out of DSH's scan directory without rewriting its contents; enabling moves it back. Deleting goes through a recycle bin.

AI can read, explain, review and work on drafts. AI-originated writes start in drafts; publishing, enabling, disabling or deleting through the DSH tool surface requires live human approval, and publish approval is bound to the whole draft package. The same model already configured in DSH is used — there is no extra API key.

## Quick start

**Requirements:** DSH Desktop **0.4.0-rc.1** on Windows is the tested combination. macOS and Linux are not runtime-verified in this release. Node.js 22+ is needed only for building from source.

### Install directly in DSH

1. Open DSH Desktop and choose **Plugins → Add plugin** in the left sidebar.
2. Enter either of these install sources:

   - **npm package name:** `dsh-skill-foundry`
   - **GitHub address:** `https://github.com/cyy13045/dsh-skill-foundry`

3. For the **npm package name**, choose **Custom URL** (自定义地址) as the install source and enter `https://registry.npmjs.org` (the official npm registry). Some public mirrors sync slowly; use the official URL if an install cannot resolve the package. Click **Install** (安装), enable **Skill Foundry** if DSH asks, then open **技能工坊** in the left sidebar. If GitHub is unreachable, use a working proxy or choose the npm package instead.

The npm package name installs v0.2.4 from the npm registry. The GitHub address installs the default branch directly (also v0.2.4); its committed `dist/` is ready to load, so pnpm does not need to run package build scripts. The two sources are alternatives: uninstall the other copy before switching sources if DSH reports that the plugin is already installed. If the npm source was used earlier, remove its install configuration in DSH before choosing the GitHub address.

v0.2.4 is a security release: Markdown rendering blocks style tags, inline styles, forms and remote media; archive and approval paths reject path collisions and concurrent changes; credential detection and AI redaction were tightened; dependencies were upgraded. See [CHANGELOG.md](CHANGELOG.md).

### Marketplace trust and automatic review

Open **Skill marketplace (技能市场)**:

- **Trust this store (信任当前商店)** saves trust for that exact store URL. Trusted imports enable directly without a manual draft publish; deterministic blocking errors and name conflicts still stay drafts, and store installs never overwrite existing skills.
- **Automatic AI review on store import** reviews non-sensitive package text with your selected DSH model and no tools. Untrusted stores auto-enable only a `pass` result with zero rule errors and zero rule warnings. If the model is uncertain, rejects the skill, returns malformed output, or fails, the skill stays an unenabled draft.
- Both trusted and untrusted results are summarized **in the marketplace page**. Use **View skill** only when you want to open that item.

### Install from a release tarball

1. Download `dsh-skill-foundry-0.2.4.tgz` and `SHA256SUMS.txt` from [Releases](https://github.com/cyy13045/dsh-skill-foundry/releases/latest).
2. Verify the download (PowerShell):

   ```powershell
   Get-FileHash .\dsh-skill-foundry-0.2.4.tgz -Algorithm SHA256
   ```

   The result should match the hash in `SHA256SUMS.txt`.
3. In **Plugins → Add plugin**, enter the absolute path of the downloaded `.tgz` file. Alternatively, install it into your **desktop** profile from a terminal:

   ```sh
   dsh plugin --profile desktop add ./dsh-skill-foundry-0.2.4.tgz
   ```

4. Reload DSH Desktop and open **技能工坊** in the left sidebar.

> **Earlier DSH builds:** 0.3.0-rc.5 lacked the bundled pnpm used by the in-app installer. DSH Desktop 0.4.0-rc.1 ships pnpm 11.28.5, and the npm/GitHub installation paths above are tested on that runtime. If an older DSH reports a missing pnpm module, update or reinstall DSH first.

### Upgrade and uninstall

Install the newer npm version or GitHub address through **Plugins → Add plugin** and reload. Uninstall through the same Plugins page. Removing the plugin does **not** erase active skills in `$DSH_HOME/skills`; your Skill Foundry data under `$DSH_HOME/skill-foundry` also remains until you remove it yourself. Back up first.

## Tested, not assumed

| Scope | Result |
|---|---|
| **Windows · DSH Desktop 0.4.0-rc.1 · v0.2.3 store import** | **Live policy acceptance:** against a temporary localhost store, an untrusted store without AI review saved a draft without leaving the page; marking the store trusted enabled `sf-accept-trusted` immediately; untrusting it and enabling automatic AI review ran the configured model, returned `pass` and auto-enabled `sf-accept-ai`, showing the full Markdown report on the store page. All test skills were permanently removed and the original store (`https://skillstore.cyy123.top`), 33 native entries and settings were restored. |
| **Windows · DSH Desktop 0.4.0-rc.1 · Add plugin** | **Earlier install acceptance for 0.2.2:** the GitHub address and npm package name are installed through the plugin manager and the enabled plugin loads as active with the workbench usable. |
| **Windows · DSH Desktop 0.4.0-rc.1 · desktop profile** | **Earlier live acceptance:** plugin loaded and active, sidebar workbench rendered with 40 skills listed, and switching to `browser-skill` loaded its details and rendered the content preview. This run did not re-run AI calls or modify skills. |
| **Windows · DSH Desktop 0.3.0-rc.5 · desktop profile (previous release)** | **Earlier live acceptance:** a test skill went through draft → publish → native DSH discovery → disable → enable → recycle bin → permanent delete, and AI explanation plus a follow-up ran on the configured model. The test skill was removed afterward. |
| **Automated suite** | **92 tests passing:** library, versions, archives, path and security regressions (including archive path-collision rejection, approval hash binding, credential-file detection, AI redaction, YAML cycle rejection and Markdown sanitization), AI tools and approval, RPC checks, bilingual key parity, package installability, plus Chinese-description, store trust/auto-review, share, GitHub authorization and update-protection suites. |
| **macOS / Linux, other DSH versions** | Designed for, but **not runtime-verified** in this release. |
| **Browser automation of every dialog and restore scenario** | Not all covered end-to-end; core domain, security and RPC boundaries are covered by tests. See [Architecture](docs/ARCHITECTURE.md). |

## Privacy and limits

- **Local-first.** No account, cloud sync or separate app. Backups can contain private attachments; treat them accordingly.
- **AI is opt-in per request.** Manual AI features and the explicit **Automatic AI review on store import** setting send selected skill text to the model configured in DSH and consume that provider's quota. Sensitive-named and binary optional files are skipped, and secret-like values are redacted; pattern matching is a safeguard, not a guarantee. Automatic review remains fallible and uses `pass` as one condition for auto-enablement.
- **Validation is not a safety certificate.** It reduces common mistakes; it does not prove a skill is safe. Skill Foundry never executes skill scripts. AI answers are advisory and can be wrong.
- **Scope of v0.2.4.** The marketplace is opt-in with no default store; accounts, review and hosting live in the separate reference store, not in this plugin. There is still no cloud sync or script execution sandbox.
- **Agent Skills standard.** Templates follow the portable layout: one directory with a root `SKILL.md`, YAML frontmatter, a trigger-oriented description and optional references. DSH-specific behavior stays at the integration boundary. See the [authoring guide](docs/authoring-guide.en.md) ([中文](docs/authoring-guide.zh.md)).

Read [SECURITY.md](SECURITY.md) for the full trust model and private vulnerability reporting.

## Development

```sh
npm ci
npm run check        # build bundles and run the test suite
npm test             # node --test; no network required
npm run build        # esbuild host + browser client into dist/
npm run assets       # sync template and authoring guides from source
```

Source builds use Node.js 22+ on Windows. Runtime dependencies are `yaml` and `fflate`; browser libraries are bundled into the client. See [Architecture](docs/ARCHITECTURE.md), [Contributing](CONTRIBUTING.md), [Changelog](CHANGELOG.md) and [Third-party notices](THIRD_PARTY_NOTICES.md).

## License

[MIT](./LICENSE) © [cyy13045](https://github.com/cyy13045)

Skill Foundry is a community plugin, not an official DeepSeek product.
