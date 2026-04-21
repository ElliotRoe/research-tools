# Deep Research Report

## Summary

- Research question: {{research_question}}
- Papers evaluated: {{papers_evaluated}}
- Budget: {{budget}}
- Highly relevant: {{hr_count}}
- Closely related: {{cr_count}}
- Ignored: {{ignore_count}}
- Adaptation rounds: {{adaptation_rounds}}
- Termination reason: {{termination_reason}}
- Confidence: {{confidence_label}}

## Highly Relevant Papers

{{#each highly_relevant}}
### {{title}} ({{year}})
- Authors: {{authors}}
- Venue: {{venue}}
- Citations: {{citationCount}}
- Semantic Scholar ID: {{paperId}}
- Why relevant: {{why_relevant}}
- Key contribution: {{key_contribution}}
{{/each}}

## Closely Related Papers

{{#each closely_related}}
- **{{title}}** ({{year}}), {{authors}}, {{venue}}, citations {{citationCount}}, S2 ID {{paperId}}.
  Relevance note: {{relevance_note}}
{{/each}}

## Synthesis

{{synthesis_paragraphs}}

## Gaps and Open Questions

{{gaps_and_open_questions}}

## Search Trace (Appendix)

### Seed queries

{{seed_queries}}

### Adaptation queries by round

{{adaptation_queries}}

### Saturation snapshot

- Last window size: {{saturation_window}}
- New HR in window: {{last_window_new_hr}}
- Saturated flag: {{saturated}}

### Error log

{{error_log}}
