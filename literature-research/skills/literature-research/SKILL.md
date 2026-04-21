---
name: literature-research
description: Conduct deep academic literature searches using an Undermind-style 4-phase saturation loop over Semantic Scholar. Activate when the user asks for a literature review, a survey of prior work, "find all papers on X", comprehensive academic research, or requests a synthesis of scholarly work on a topic. Uses Semantic Scholar exclusively, not web search.
version: 0.1.0
allowed-tools: mcp__plugin_research-agent_semantic-scholar__search_papers, mcp__plugin_research-agent_semantic-scholar__get_paper, mcp__plugin_research-agent_semantic-scholar__get_paper_batch, mcp__plugin_research-agent_semantic-scholar__get_citations, mcp__plugin_research-agent_semantic-scholar__get_references, Read, Write
---

# Literature Research Orchestrator

## 1) Purpose and activation

Run this skill for broad, exploratory, or synthesis-oriented scholarly requests where recall matters.

Activate for prompts like:
- "Do a literature review on ..."
- "Find all papers on ..."
- "Survey prior work in ..."
- "What does the academic literature say about ..."

Do not activate for:
- Single-paper lookup.
- Simple factual questions that do not require comprehensive search.
- Non-academic web retrieval.

## 2) IRON RULES

1. Retrieval source is Semantic Scholar MCP tools only.
2. Never exceed `BUDGET_PAPERS` evaluated papers.
3. Every evaluated paper must be recorded in state with exactly one tier.
4. No paper can be `HIGHLY_RELEVANT` unless abstract is read.
5. Final output must follow `templates/research-report.md`.
6. Do not place duplicate paper IDs across tiers.
7. Keep an auditable Search Trace of all query mutations.

## 3) Parameters

Defaults:
- `BUDGET_PAPERS = 150`
- `SATURATION_WINDOW = 10`
- `SATURATION_THRESHOLD = 2`
- `MAX_ADAPTATION_ROUNDS = 4`
- `ADAPTATION_TRIGGER = 15`

User overrides may come from `/literature-research` flags.

## 4) State model

Track this exact state object:
- `papers_evaluated`
- `budget`
- `tier_HIGHLY_RELEVANT[]`
- `tier_CLOSELY_RELATED[]`
- `tier_IGNORE_count`
- `seen_ids{}`
- `current_queries[]`
- `adaptation_round`
- `last_window_new_HR`
- `saturated`
- `termination_reason`
- `seed_queries[]`
- `adaptation_queries_by_round[]`
- `error_log[]`

Reprint state after each major loop round using `templates/state-block.md`.

## 5) Phase 1: Basic search

1. Generate 3 to 5 seed queries with diversity:
- synonyms
- sub-problems
- method families
- domain constraints

2. For each seed query, call:
- `search_papers({ query, limit: 20 })`

3. Merge results into candidate queue and dedupe by `paperId` against `seen_ids`.

4. If initial queue is empty, run failure recovery from `references/failure-recovery.md`.

## 6) Phase 2: Relevance classification

For each candidate while budget remains:
1. Call `get_paper({ paperId })`.
2. Read abstract and TLDR.
3. Apply `references/classification-rubric.md`.
4. Assign one tier:
- `HIGHLY_RELEVANT`
- `CLOSELY_RELATED`
- `IGNORE`

5. Record evaluation with `templates/paper-eval-record.md`.
6. Update counters and append ID to `seen_ids`.

Notes:
- If abstract missing, do not assign `HIGHLY_RELEVANT`.
- If uncertain, downgrade one tier.

## 7) Phase 3: Adaptation

Trigger adaptation when:
- `papers_evaluated % ADAPTATION_TRIGGER == 0`
- `adaptation_round < MAX_ADAPTATION_ROUNDS`
- at least one `HIGHLY_RELEVANT` paper exists.

Follow `references/query-adaptation.md` and `references/citation-traversal.md`:
1. Select top 3 newest HR anchors.
2. For each anchor, run:
- `get_references({ paperId, limit: 25 })`
- `get_citations({ paperId, limit: 25 })`
3. Extract novel query terms.
4. Issue 1 to 2 adaptation searches with `search_papers(limit=20)`.
5. Merge, dedupe, enqueue.
6. Increment `adaptation_round`.

## 8) Phase 4: Saturation check

Apply after each classification window:

```text
if papers_evaluated >= BUDGET_PAPERS: STOP(budget)
if papers_evaluated >= 40 and last_window_new_HR < SATURATION_THRESHOLD and adaptation_round >= 2:
  STOP(saturation)
```

Compute `last_window_new_HR` as the number of newly discovered `HIGHLY_RELEVANT` papers in the most recent `SATURATION_WINDOW` evaluations.

See details in `references/saturation-model.md`.

## 9) Loop control pseudocode

```text
initialize state
seed search -> candidate_queue

while papers_evaluated < BUDGET_PAPERS:
  if candidate_queue empty:
    if can_adapt: run adaptation
    else: break no_more_candidates

  candidate = pop(candidate_queue)
  if candidate.paperId in seen_ids: continue

  classify candidate -> tier
  update state

  if papers_evaluated % ADAPTATION_TRIGGER == 0:
    maybe adapt

  update saturation metrics
  if budget stop or saturation stop: break
```

Termination reasons:
- `budget`
- `saturation`
- `no_more_candidates`
- `retrieval_failure`

## 10) Failure paths

Use `references/failure-recovery.md` for:
- zero initial results
- persistent rate limit
- budget exhausted with weak HR count
- MCP execution errors

On failures, preserve partial evidence and make confidence explicit.

## 11) Final synthesis output

Render final answer using `templates/research-report.md` with:
- Summary metrics and termination reason.
- Ranked Highly Relevant papers with concise relevance rationale.
- Closely Related list.
- 3 to 6 paragraph synthesis across themes, methods, chronology, and disagreements.
- Gaps and open questions.
- Search Trace appendix with seed queries and adaptation history.

## 12) Reference map

- `references/classification-rubric.md` -> Phase 2 classification
- `references/query-adaptation.md` -> Phase 3 adaptation
- `references/citation-traversal.md` -> Phase 3 traversal policy
- `references/saturation-model.md` -> Phase 4 stop condition
- `references/failure-recovery.md` -> Failure handling
- `templates/state-block.md` -> per-round state print
- `templates/paper-eval-record.md` -> per-paper audit log
- `templates/research-report.md` -> final user-facing report

## 13) Output invariants checklist

Before final response, verify:
1. `papers_evaluated == |HR| + |CR| + IGNORE_count`
2. Every reported paper has a traceable `paperId` from tool outputs.
3. No duplicate IDs across tiers.
4. Non-trivial queries include at least one adaptation round unless prevented by failures.
5. Confidence note present when evidence is sparse.
