/** The canonical, portable Agent Skills template returned to people and AI. */
export const SKILL_TEMPLATE = `---
name: my-skill
description: "Help [who] [achieve a specific outcome] from [input or situation]. Use when [the distinct trigger or request that should select this skill]."
license: MIT
compatibility: "Works in DSH 0.3.x. Replace this note if the workflow needs tools, network access, or specific runtimes."
metadata:
  author: "your-name"
  version: "0.1.0"
---

# My skill

## Outcome

State the concrete result this skill produces. Keep one repeatable workflow per skill.

## Inputs

- Required: [input, file, or decision the agent cannot safely guess].
- Optional: [nice-to-have input and its default].

If a required input is missing, ask one concise question before continuing.

## Workflow

1. Inspect the supplied input and confirm the task matches the description above.
2. Perform the smallest reliable sequence of steps that reaches the outcome.
3. Check the result against the acceptance criteria below.
4. Return the deliverable, plus any limitation the user must know.

## Acceptance criteria

- [Observable condition that proves the task succeeded.]
- [Important boundary: what must not be changed, skipped, or invented.]

## Safety and escalation

- Do not invent facts, files, or command results. State what is missing.
- Ask before destructive, irreversible, or externally visible actions.
- Never place credentials in this skill or its output.

## Output

Describe the expected format, location, and length of the final response or artifact.
`;

export const AUTHORING_GUIDE_EN = `# Authoring a portable skill

The template follows the Agent Skills open standard: one directory, a root \`SKILL.md\` with YAML frontmatter, then Markdown instructions. A skill is reusable instructions for an agent, not an executable plugin.

## Required metadata

- \`name\`: lowercase kebab-case, at most 64 characters; the directory name must match it.
- \`description\`: at most 1024 characters. Put the outcome and the genuinely distinct triggers first. DSH shows a shortened catalog description, so avoid burying the trigger at the end.
- The body: write a focused procedure in plain Markdown. Prefer fewer than 500 lines.

## Optional metadata and progressive disclosure

- \`license\`, \`compatibility\` (at most 500 characters), and a string-valued \`metadata\` map are portable.
- Keep always-needed steps in \`SKILL.md\`. Move branch-specific detail into \`references/\`, reusable deterministic helpers into \`scripts/\`, and files used in output into \`assets/\`.
- Link supporting files with relative forward-slash paths. Never use absolute paths or paths that escape the skill directory.
- Do not add files the workflow never references. Do not bundle credentials or private keys.

## Writing for an agent

- Lead with the outcome and the boundary. Write direct, testable instructions.
- Say what to do when input is missing or a check fails.
- Include one compact example only when it clarifies an ambiguous format or decision.
- Avoid vague advice the model already follows, duplicated rules, and stale notes.
- Never claim a check ran when it did not. A clean lint is not proof that instructions are safe.

## DSH notes

- DSH 0.3.x discovers global skills in \`$DSH_HOME/skills/<name>/SKILL.md\`.
- \`disable-model-invocation\` and \`user-invocable\` are DSH-specific flags. They are preserved but are not part of the portable core; omit them from shared templates.
- \`allowed-tools\` is experimental and is not a security boundary. Do not rely on it to grant or enforce permissions.
- Skill Foundry checks structure and common risky patterns, and can ask your configured model for an advisory content review. Neither proves that a third-party skill is safe. Read it before enabling it.
`;

export const AUTHORING_GUIDE_ZH = `# 编写可移植技能

本模板遵循 Agent Skills 开放标准：一个技能一个目录，根目录有带 YAML frontmatter 的 \`SKILL.md\`，后面是 Markdown 指令。技能是给代理复用的工作说明，不是可执行插件。

## 必填元数据

- \`name\`：小写 kebab-case，最多 64 个字符；目录名必须与它一致。
- \`description\`：最多 1024 个字符。先写要达成的结果和真正有区分度的触发条件。DSH 在目录中会缩短描述，不要把关键触发词埋在末尾。
- 正文：用清晰的 Markdown 写一套聚焦的流程，建议少于 500 行。

## 可选元数据与渐进披露

- \`license\`、\`compatibility\`（最多 500 字符）和值为字符串的 \`metadata\` 映射可随技能携带。
- 每次都要的步骤留在 \`SKILL.md\`；只在部分分支需要的细节放 \`references/\`；可复用的确定性辅助脚本放 \`scripts/\`；产出时使用的文件放 \`assets/\`。
- 用正斜杠相对路径引用附件，不要用绝对路径或逃出技能目录的路径。
- 不要放流程用不到的附件，不要把凭据或私钥打包进去。

## 写给代理看

- 先写结果和边界，使用直接、可检验的指令。
- 写明输入缺失或检查失败时该怎么办。
- 只有例子能澄清格式或判断时才放一个简短示例。
- 避免模型本来就会遵守的空话、重复规则和过期备注。
- 没做的检查不能写成做过；结构检查通过也不等于内容安全。

## DSH 说明

- DSH 0.3.x 从 \`$DSH_HOME/skills/<name>/SKILL.md\` 发现用户全局技能。
- \`disable-model-invocation\` 与 \`user-invocable\` 是 DSH 专用字段，会原样保留，但不属于可移植核心，分享模板不要包含它们。
- \`allowed-tools\` 是实验字段，不是权限边界，不能靠它授予或强制执行权限。
- 技能工坊会检查结构及常见风险模式，也可调用你配置的模型做建议性内容审查；两者都不能证明第三方技能安全，启用前仍需阅读。
`;

export function templateFor(locale = 'en') {
  const zh = String(locale).toLowerCase().startsWith('zh')
  return {
    template: SKILL_TEMPLATE,
    guide: zh ? AUTHORING_GUIDE_ZH : AUTHORING_GUIDE_EN,
    language: zh ? 'zh' : 'en',
  }
}
