# Qualification flow

Qualification is recorded once per work item (project, epic or ticket) and inherited by time entries. This is a recording and review aid, not a decision engine.

## Criteria

The questions follow the Frascati-style tests used in Irish Revenue guidance. In summary, the work should aim at something that is:

1. Novel: seeks a technological advancement, not just a new product for the company.
2. Uncertain: there was a technological uncertainty at the start that a competent professional could not resolve from existing knowledge.
3. Systematic: investigated in a planned, recorded way (hypotheses, experiments, results).
4. Creative or original: not routine application of known techniques.
5. Transferable or reproducible: the knowledge gained is capable of being recorded and reused.

Check the current wording of the legislation and guidance with your adviser. The questions are configurable so wording can follow changes.

## Outcomes

- `qualifies`
- `does_not_qualify` (with a reason, always)
- `needs_review` (default for any new item)

Doing nothing is never an implicit "qualifies". New items start as `needs_review`.

## Steps

1. Capture. When a work item appears (manual or imported), it is created as `needs_review`.
2. Prompt. The tool asks, at item level, short questions:
   - What is the objective, and what advancement does it seek?
   - What was uncertain at the start? Why could it not be looked up or deduced?
   - How will you investigate (experiments, prototypes, benchmarks)? Where will results be recorded?
   - What would a competent professional already know here?
   - What is routine in this item (configuration, standard integration, bug fixes of known type)?
3. Suggest (optional). With a user-supplied LLM key, the tool drafts answers and a proposed outcome from the item text. The draft is clearly marked as a suggestion.
4. Compare. The tool shows similar decided cases from the library.
5. Review. A named reviewer (not necessarily the person who logs time) records the outcome and a reason. Reviewer, time, and version are stored.
6. Inherit. All entries on the item show the derived result. Child items inherit from parents unless they carry their own decision.
7. Version. A changed decision creates a new version. Entries locked under an earlier version keep that version number. Reports show which version applied.
8. Library. Reviewer can promote a decision into the decided-cases library as a reusable precedent.

## Mixed work

When an item contains both R&D and routine work, prefer splitting the item. If that is not possible, the item carries an apportionment percentage with a written basis, and reports show both parts.

## Why "does not qualify" matters

A claim that visibly excludes routine work shows discipline. The tool treats exclusions as recorded decisions with reasons, not as the absence of a tag.
