# Query Adaptation Protocol

Run this protocol every `ADAPTATION_TRIGGER` classifications, capped by `MAX_ADAPTATION_ROUNDS`.

## Step 1: pick adaptation anchors

Select up to 3 `HIGHLY_RELEVANT` papers, prioritizing:
1. Newest year first.
2. Distinct method clusters (avoid near-duplicates).
3. Strong citation connectivity.

## Step 2: traverse one hop

For each anchor paper ID:
- Call `get_references` with `limit=25`.
- Call `get_citations` with `limit=25`.

Use depth exactly 1. Do not recursively traverse citations of citations.

## Step 3: extract query candidates

From anchor + one-hop papers, extract novel terms:
- Method names.
- Task variants.
- Dataset or benchmark names.
- Domain-specific terminology.

Drop terms already dominant in current query set.

## Step 4: launch adaptation searches

Create 1-2 new queries that combine:
- Core problem terms from user question.
- 1-2 novel terms discovered above.

Call `search_papers` for each new query (`limit=20`), merge with candidate queue, and dedupe by `paperId`.

## Guardrails

- Never exceed `BUDGET_PAPERS`.
- Skip adaptation if `HIGHLY_RELEVANT` is empty.
- If adaptation yields zero novel candidates twice in a row, mark as possible saturation.
