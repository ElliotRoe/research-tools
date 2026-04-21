---
name: literature-research
description: Run a deep academic research loop on a topic using Semantic Scholar.
argument-hint: <research question> [--budget N] [--max-rounds N]
allowed-tools: mcp__plugin_research-agent_semantic-scholar__*, Read, Write
---

Run the `literature-research` skill on the provided research question.

Execution rules:
- Extract the research question from the command arguments.
- Parse optional flags:
  - `--budget N` -> overrides `BUDGET_PAPERS`.
  - `--max-rounds N` -> overrides `MAX_ADAPTATION_ROUNDS`.
- Confirm parsed values before starting.
- Execute the full 4-phase saturation loop from the skill.
- End with the report format in `skills/literature-research/templates/research-report.md`.

If no research question is provided, ask for one concise topic statement.
