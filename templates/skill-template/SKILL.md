---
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
