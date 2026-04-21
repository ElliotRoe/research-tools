# Failure Recovery

Map failures to deterministic actions.

## 0 results from initial seed searches

Signal:
- All seed `search_papers` calls return empty.

Recovery:
1. Reframe query with broader synonyms and remove restrictive filters.
2. Retry with 3 new seed queries.
3. If still empty, stop and report no evidence found, including attempted queries.

## Persistent 429 / rate limiting

Signal:
- MCP tool returns `{ error: "rate_limited", retryAfterSeconds: N }` repeatedly.

Recovery:
1. Wait `retryAfterSeconds` (or fallback 30s).
2. Reduce burstiness (fewer adaptation calls in parallel conceptually).
3. Retry same step.
4. After repeated failures, stop with partial results and explicit low-confidence note.

## Budget exhausted with fewer than 3 HIGHLY_RELEVANT papers

Signal:
- `papers_evaluated == BUDGET_PAPERS` and `|HIGHLY_RELEVANT| < 3`.

Recovery:
1. Report low-confidence outcome.
2. Include best `CLOSELY_RELATED` evidence.
3. Recommend a follow-up run with broader query framing or larger budget.

## MCP tool execution error

Signal:
- Tool call fails with transport/schema/upstream error.

Recovery:
1. Retry once.
2. If repeated, continue with remaining available evidence where possible.
3. Record error in Search Trace appendix.
4. If core retrieval unavailable, terminate with explicit failure reason.
