# Authoring a portable skill

The template follows the Agent Skills open standard: one directory, a root `SKILL.md` with YAML frontmatter, then Markdown instructions. A skill is reusable instructions for an agent, not an executable plugin.

## Required metadata

- `name`: lowercase kebab-case, at most 64 characters; the directory name must match it.
- `description`: at most 1024 characters. Put the outcome and the genuinely distinct triggers first. DSH shows a shortened catalog description, so avoid burying the trigger at the end.
- The body: write a focused procedure in plain Markdown. Prefer fewer than 500 lines.

## Optional metadata and progressive disclosure

- `license`, `compatibility` (at most 500 characters), and a string-valued `metadata` map are portable.
- Keep always-needed steps in `SKILL.md`. Move branch-specific detail into `references/`, reusable deterministic helpers into `scripts/`, and files used in output into `assets/`.
- Link supporting files with relative forward-slash paths. Never use absolute paths or paths that escape the skill directory.
- Do not add files the workflow never references. Do not bundle credentials or private keys.

## Writing for an agent

- Lead with the outcome and the boundary. Write direct, testable instructions.
- Say what to do when input is missing or a check fails.
- Include one compact example only when it clarifies an ambiguous format or decision.
- Avoid vague advice the model already follows, duplicated rules, and stale notes.
- Never claim a check ran when it did not. A clean lint is not proof that instructions are safe.

## DSH notes

- DSH 0.3.x discovers global skills in `$DSH_HOME/skills/<name>/SKILL.md`.
- `disable-model-invocation` and `user-invocable` are DSH-specific flags. They are preserved but are not part of the portable core; omit them from shared templates.
- `allowed-tools` is experimental and is not a security boundary. Do not rely on it to grant or enforce permissions.
- Skill Foundry checks structure and common risky patterns, and can ask your configured model for an advisory content review. Neither proves that a third-party skill is safe. Read it before enabling it.

