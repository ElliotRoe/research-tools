# Plan: `research-agent` Claude Code Plugin

## Context

We are building a web-accessible deep research agent prototype that runs on a Linux server and is powered by a single installed Claude Code account. This plan covers **the Claude Code plugin** that gives Claude the capability to conduct deep academic research — it is the "brain" half of the system; a web UI will be built separately later.

The plugin is modeled on **Undermind's** approach to academic literature search (per their whitepaper):
- 4-phase loop: basic search → LLM-based 3-tier relevance classification → adaptation/exploration → saturation-based termination
- Underlying data source: **Semantic Scholar** (not web search)
- Reported behavior: τ ≈ 80 papers median, budget 150 papers ≈ 85% recall, ~98% classification accuracy

The plugin's structural patterns are **inspired by** (not copied from) a reference literature-research skill — specifically: a thin orchestrator SKILL.md, a `references/` subfolder of detailed protocols, a `templates/` subfolder for output shapes, IRON RULES for non-negotiable behaviors, explicit state-block tracking, and documented failure paths. No text, prompts, or rubric content will be copied from the reference skill.

The plugin lives as the root of the existing git repo at `/Users/elliotroe/Documents/Github/research-agent/`.

## User-selected parameters

- **Plugin root**: `/Users/elliotroe/Documents/Github/research-agent/` (already a git repo, currently empty)
- **Plugin name (manifest)**: `research-agent`
- **Default `BUDGET_PAPERS`**: 150
- **Content source for classification**: abstract + S2 `tldr` only (no PDF fetch in v0.1)
- **Invocation**: auto-activation via description trigger **plus** explicit `/literature-research` slash command

## Directory structure (new files)

```
/Users/elliotroe/Documents/Github/research-agent/
├── .claude-plugin/
│   └── plugin.json
├── .mcp.json
├── README.md
├── commands/
│   └── literature-research.md                    # /literature-research slash command
├── skills/
│   └── literature-research/
│       ├── SKILL.md                        # Main orchestrator (~400 lines)
│       ├── references/
│       │   ├── classification-rubric.md
│       │   ├── saturation-model.md
│       │   ├── query-adaptation.md
│       │   ├── citation-traversal.md
│       │   └── failure-recovery.md
│       └── templates/
│           ├── research-report.md
│           ├── state-block.md
│           └── paper-eval-record.md
└── servers/
    └── semantic-scholar/
        ├── package.json
        ├── tsconfig.json
        ├── src/
        │   ├── index.ts                    # MCP stdio entrypoint
        │   ├── s2-client.ts                # Fetch wrapper + retry/backoff
        │   ├── tools.ts                    # Tool definitions + handlers
        │   └── shapes.ts                   # MINIMAL/DETAILED field presets
        └── dist/                           # compiled JS, committed
```

## `plugin.json` manifest

```json
{
  "name": "research-agent",
  "version": "0.1.0",
  "description": "Deep academic research agent using an Undermind-inspired saturation-driven search loop over Semantic Scholar.",
  "author": { "name": "Elliot Roe", "email": "elliotbroe@gmail.com" },
  "keywords": ["research", "academic", "semantic-scholar", "literature-review"],
  "license": "MIT"
}
```

MCP tool-name prefix becomes `mcp__plugin_research-agent_semantic-scholar__<tool>`.

## `.mcp.json`

```json
{
  "mcpServers": {
    "semantic-scholar": {
      "command": "node",
      "args": ["${CLAUDE_PLUGIN_ROOT}/servers/semantic-scholar/dist/index.js"],
      "env": { "SEMANTIC_SCHOLAR_API_KEY": "${SEMANTIC_SCHOLAR_API_KEY:-}" }
    }
  }
}
```

API key optional — falls back to shared pool. Compiled JS shipped so there's no install-time build.

## Semantic Scholar MCP server

Stack: Node + TypeScript + `@modelcontextprotocol/sdk`, stdio transport. **Never use `console.log`** — corrupts JSON-RPC. All logging via `console.error`.

Base URL: `https://api.semanticscholar.org/graph/v1/`

### Tools exposed

| Tool | S2 endpoint | Purpose |
|---|---|---|
| `search_papers` | `GET /paper/search` | Keyword search, optional `year`, `fieldsOfStudy`, `minCitationCount`, `venue`, `author` filters |
| `get_paper` | `GET /paper/{id}` | Paper metadata with abstract + tldr |
| `get_paper_batch` | `POST /paper/batch` | Bulk lookup up to 500 IDs (used heavily for adaptation) |
| `get_citations` | `GET /paper/{id}/citations` | Papers citing this one |
| `get_references` | `GET /paper/{id}/references` | Papers this one cites |

### Output shaping (context-cost lever; `shapes.ts`)

- `MINIMAL_FIELDS` (search, citations, references, batch): `paperId, title, year, authors.name[:3], citationCount, venue, tldr.text`
- `DETAILED_FIELDS` (get_paper): `MINIMAL + abstract + referenceCount + fieldsOfStudy + openAccessPdf.url`
- Authors trimmed to first 3 + `"et al. (N more)"`; abstracts truncated at 2000 chars.

### Rate-limit strategy (`s2-client.ts`)

- Exponential backoff on 429/5xx: `min(2^attempt * 500ms, 30s)` + jitter, max 5 attempts.
- Soft in-flight concurrency cap: 1 without API key, 3 with key.
- After 5 failures returns structured error `{ error: "rate_limited", retryAfterSeconds: N }` so the skill can pause.

## Skill design — `skills/literature-research/SKILL.md`

### Frontmatter

```yaml
---
name: literature-research
description: Conduct deep academic literature searches using an Undermind-style 4-phase saturation loop over Semantic Scholar. Activate when the user asks for a literature review, a survey of prior work, "find all papers on X", comprehensive academic research, or requests a synthesis of scholarly work on a topic. Uses Semantic Scholar exclusively, not web search.
version: 0.1.0
allowed-tools: mcp__plugin_research-agent_semantic-scholar__search_papers, mcp__plugin_research-agent_semantic-scholar__get_paper, mcp__plugin_research-agent_semantic-scholar__get_paper_batch, mcp__plugin_research-agent_semantic-scholar__get_citations, mcp__plugin_research-agent_semantic-scholar__get_references, Read, Write
---
```

### Section structure

1. **Purpose & activation signals** — when to run; when to decline (single-paper questions, purely factual queries).
2. **IRON RULES** — Semantic Scholar MCP only (no WebSearch/WebFetch for retrieval); never exceed `BUDGET_PAPERS`; every evaluated paper recorded in state with a tier; no paper may be HIGHLY_RELEVANT without its abstract being read; final output must use `templates/research-report.md`.
3. **Parameters** — `BUDGET_PAPERS=150`, `SATURATION_WINDOW=10`, `SATURATION_THRESHOLD=2`, `MAX_ADAPTATION_ROUNDS=4`, `ADAPTATION_TRIGGER=15`, all user-overridable via the slash command.
4. **State block** — Claude re-prints after each round per `templates/state-block.md`:
   ```
   STATE:
     papers_evaluated, budget, tier_HIGHLY_RELEVANT[], tier_CLOSELY_RELATED[],
     tier_IGNORE_count, seen_ids{}, current_queries[], adaptation_round,
     last_window_new_HR, saturated
   ```
5. **Phase 1 — Basic search** — generate 3–5 diverse seed queries (synonyms, sub-aspects, method names), run `search_papers` each with `limit=20`, dedupe into candidate queue.
6. **Phase 2 — Relevance classification** — for each candidate, call `get_paper`, apply the `classification-rubric.md`, assign a tier, append to state.
7. **Phase 3 — Adaptation** — every `ADAPTATION_TRIGGER=15` classifications, follow `query-adaptation.md`: take top 3 newest HR papers, call `get_references` + `get_citations` (limit=25 each), extract novel noun phrases to seed 1–2 new `search_papers` calls. Capped at `MAX_ADAPTATION_ROUNDS=4`.
8. **Phase 4 — Saturation check** — lightweight τ-fit approximation from `saturation-model.md`:
   ```
   if papers_evaluated >= BUDGET_PAPERS: STOP(budget)
   if papers_evaluated >= 40 AND last_window_new_HR < SATURATION_THRESHOLD
      AND adaptation_round >= 2: STOP(saturation)
   ```
9. **Loop control** — explicit pseudocode with continue/break conditions.
10. **Failure paths** (→ `failure-recovery.md`) — 0 results, persistent 429, budget exhausted with <3 HR, MCP error.
11. **Final synthesis** — render using `templates/research-report.md`.
12. **Reference map** — table linking each reference/template file to the phase that consumes it.

### Reference subfiles

- **`classification-rubric.md`** — 3-tier criteria (HIGHLY_RELEVANT / CLOSELY_RELATED / IGNORE), 4-question decision checklist, "when uncertain → downgrade" rule, 3 synthetic borderline examples.
- **`saturation-model.md`** — Undermind's τ-fit math sketch, derivation of why the rolling-window heuristic approximates it, tunable knobs.
- **`query-adaptation.md`** — 4-step protocol for mutating queries from HR papers; explicit MCP tool calls per step.
- **`citation-traversal.md`** — when to prefer `get_references` (foundational lineage) vs `get_citations` (follow-up work); depth cap of 1.
- **`failure-recovery.md`** — signal→recovery-action mapping.

### Output template — `templates/research-report.md`

Sections: Summary (metrics + termination reason) · Highly Relevant Papers (title, authors, venue/citations, S2 ID, why-relevant 1–2 sentences, key contribution 1 sentence) · Closely Related Papers (terser) · Synthesis (3–6 paragraphs: themes, methodological clusters, chronology, consensus/disagreement) · Gaps & Open Questions · Search Trace appendix (seed queries, per-round adaptation queries, saturation window snapshot).

## Slash command — `commands/literature-research.md`

```yaml
---
name: literature-research
description: Run a deep academic research loop on a topic using Semantic Scholar.
argument-hint: <research question> [--budget N] [--max-rounds N]
allowed-tools: mcp__plugin_research-agent_semantic-scholar__*, Read, Write
---
```

Command body invokes the skill explicitly with the user's query and any flag overrides.

## Verification plan

### Standalone MCP verification
Run `npx @modelcontextprotocol/inspector node servers/semantic-scholar/dist/index.js`:
- All 5 tools listed with valid schemas.
- `search_papers({query: "transformer attention", limit: 5})` returns 5 trimmed records.
- `get_paper` returns abstract + tldr.
- `get_paper_batch` with 10 IDs returns 10 records.
- Flood requests without key to force 429; verify exponential backoff, eventual success or structured error.

### End-to-end skill verification
Install via `/plugin install ~/Documents/Github/research-agent`. Test prompts:
1. **Narrow**: "Find papers on Byzantine fault tolerance in permissioned blockchains" — expect 5–10 HR, early saturation.
2. **Broad**: "Literature on retrieval-augmented generation" — expect budget-hit or higher adaptation rounds; coherent synthesis.
3. **Adversarial empty**: "Papers on quantum gravity applied to sourdough fermentation" — expect graceful failure-recovery message.
4. **Budget override**: `/literature-research "RAG literature" --budget 50` — early termination, flagged low-confidence.

### Invariants in every successful output
- Every reported paper has an S2 ID traceable to a tool call in the Search Trace.
- `papers_evaluated` in summary == `|HR| + |CR| + IGNORE_count`.
- No duplicate paper IDs across tiers.
- Search Trace shows ≥1 adaptation round for non-trivial queries.

### Cost telemetry
Log token usage on the three test prompts; set the per-run baseline so `BUDGET_PAPERS` default can be tuned downward if it proves too expensive for the shared account.

## Critical files to create

- `/Users/elliotroe/Documents/Github/research-agent/.claude-plugin/plugin.json`
- `/Users/elliotroe/Documents/Github/research-agent/.mcp.json`
- `/Users/elliotroe/Documents/Github/research-agent/commands/literature-research.md`
- `/Users/elliotroe/Documents/Github/research-agent/skills/literature-research/SKILL.md`
- `/Users/elliotroe/Documents/Github/research-agent/skills/literature-research/references/*.md` (5 files)
- `/Users/elliotroe/Documents/Github/research-agent/skills/literature-research/templates/*.md` (3 files)
- `/Users/elliotroe/Documents/Github/research-agent/servers/semantic-scholar/src/index.ts`
- `/Users/elliotroe/Documents/Github/research-agent/servers/semantic-scholar/src/s2-client.ts`
- `/Users/elliotroe/Documents/Github/research-agent/servers/semantic-scholar/src/tools.ts`
- `/Users/elliotroe/Documents/Github/research-agent/servers/semantic-scholar/src/shapes.ts`
- `/Users/elliotroe/Documents/Github/research-agent/servers/semantic-scholar/package.json`
- `/Users/elliotroe/Documents/Github/research-agent/servers/semantic-scholar/tsconfig.json`
- `/Users/elliotroe/Documents/Github/research-agent/README.md`

## Out of scope for v0.1 (explicit non-goals)

- Open-access PDF fetching and parsing (abstract + tldr only).
- Full exponential τ-fit in code (rolling-window heuristic suffices).
- Web UI / server wrapper (separate later project).
- Caching layer for S2 responses (stateless for v0.1).
- Multi-user session isolation (handled by the future web layer).
