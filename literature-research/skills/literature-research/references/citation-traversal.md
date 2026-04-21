# Citation Traversal Guide

Use citation traversal only as a focused expansion mechanism around `HIGHLY_RELEVANT` anchors.

## When to prefer references

Prefer `get_references` when you need:
- Foundational lineage.
- Earlier methods/theory a paper is built on.
- Historical context and origin papers.

## When to prefer citations

Prefer `get_citations` when you need:
- Follow-up work and descendants.
- Newer variants/improvements.
- Recent benchmarks and replications.

## Traversal policy

- Depth cap: 1 hop only.
- Standard per-call limit: 25.
- Dedupe strictly by `paperId` before classification.
- Prioritize papers with abstract/tldr present for efficient triage.

## Balance heuristic

When both are available, keep a rough 50/50 split across references and citations to avoid over-biasing toward only old or only new work.
