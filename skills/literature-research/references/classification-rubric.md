# Classification Rubric

This rubric assigns each paper to exactly one tier:
- `HIGHLY_RELEVANT`
- `CLOSELY_RELATED`
- `IGNORE`

## Decision checklist (in order)

1. Does the paper directly address the user's research question or a central subproblem?
2. Does the paper contribute substantive method/theory/evaluation content (not just mention)?
3. Is the paper close in domain/task/data/modality to the target scope?
4. Is the paper likely to materially change the final synthesis if included?

## Tier criteria

### HIGHLY_RELEVANT
Assign when:
- Checklist Q1 is clearly yes, and
- At least one of Q2/Q4 is clearly yes.

Typical signals:
- Primary method paper for the target problem.
- Core benchmark or foundational theory directly in scope.
- Strong empirical comparison in the same task setting.

### CLOSELY_RELATED
Assign when:
- Adjacent in method/domain but not central, or
- Provides transferable findings but with scope mismatch, or
- Background/foundational relevance without direct fit to the prompt.

Typical signals:
- Same method family, different task.
- Same task, materially different constraints.
- Useful context likely cited in discussion but not main evidence.

### IGNORE
Assign when:
- Off-topic by problem/domain, or
- Too shallow to inform synthesis, or
- Metadata-only fit with no substantive relevance.

Typical signals:
- Keyword collision without conceptual overlap.
- Application/domain mismatch with low transfer value.
- Non-scholarly or insufficient paper content.

## Confidence handling

When uncertain, downgrade one level:
- likely `HIGHLY_RELEVANT` -> `CLOSELY_RELATED`
- likely `CLOSELY_RELATED` -> `IGNORE`

Never assign `HIGHLY_RELEVANT` unless abstract has been read.

## Borderline examples (synthetic)

1. Query: "RAG for long-context QA".
   - Paper: dense retrieval for open-domain QA (pre-RAG framing).
   - Decision: `CLOSELY_RELATED` (method lineage, not direct target setup).

2. Query: "Byzantine fault tolerance in permissioned blockchains".
   - Paper: BFT in generic distributed databases without blockchain assumptions.
   - Decision: `CLOSELY_RELATED` (foundational but partial scope match).

3. Query: "Diffusion models for medical image segmentation".
   - Paper: diffusion for natural-image generation only.
   - Decision: `IGNORE` (method family overlap, task mismatch too large).
