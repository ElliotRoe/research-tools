# Saturation Model

## Goal

Stop when additional search effort yields diminishing returns in new `HIGHLY_RELEVANT` papers.

## Undermind-style intuition

Let discovery of novel relevant papers decay as search broadens and revisits connected neighborhoods. A tau-like process models novelty rate reduction over effort.

## Practical approximation

Use a rolling window over recent evaluations:
- `SATURATION_WINDOW`: number of most-recent classifications considered.
- `last_window_new_HR`: number of newly discovered `HIGHLY_RELEVANT` papers in that window.

Heuristic stop:
- If `papers_evaluated >= 40`
- and `last_window_new_HR < SATURATION_THRESHOLD`
- and `adaptation_round >= 2`
then terminate with reason `saturation`.

## Why this approximates tau-fit

A strict tau fit requires repeated parameter estimation and enough observation history. The rolling-window signal acts as a low-cost proxy for local novelty slope:
- high novelty slope -> larger `last_window_new_HR`
- flattening slope -> near-zero incremental discoveries

With adaptation rounds included, this avoids premature stopping before graph expansion has had a chance to surface new clusters.

## Tuning knobs

- Lower `SATURATION_THRESHOLD` -> longer search, higher recall.
- Smaller `SATURATION_WINDOW` -> more reactive, noisier stop behavior.
- Higher minimum round/evaluation floor -> safer against early false saturation.

## Hard stop

Always terminate at `BUDGET_PAPERS` even if saturation not reached.
