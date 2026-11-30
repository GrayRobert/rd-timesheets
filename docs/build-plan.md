# Build plan

Each phase should be usable on its own.

## Phase 0: skeleton (this commit)
- Static page, in-memory model, two validation rules.
- Docs: spec, qualification flow, compliance notes.

## Phase 1: capture, entry rules, live validation
- Projects, work items, roster, leave data model.
- Time entry UI with keyboard-first flow.
- Qualification record per item with versioning and reviewer step (manual, no LLM).
- Live validation per [spec.md](spec.md) section 5.
- Periods: open, submitted, locked, with approve step.
- JSON export and import. Local persistence in the browser as a convenience copy.
- Unit tests for model and validation (Node's built-in test runner, no dependencies).
- Done when: a team can log a month of time and lock it without touching a spreadsheet.

## Phase 2: reports and Google Sheets
- Google sign-in via the token client, `drive.file` scope, in-memory token.
- Create or pick a Sheet, write each record type to its own tab with RAW values.
- Sync model: simple last-write-wins per row with a version column, conflict warning.
- Report tab: R&D vs Non-R&D per person, per project, with totals and reconciliation checks.
- Replace the spreadsheet pivot step completely.
- Optional importer from a time tracker CSV export to ease migration.
- Done when: the year-end report is one button.

## Phase 3: assistance and evidence pack
- Bring-your-own LLM key (in memory only), suggested qualification answers, similar-case lookup.
- Decided-cases library UI.
- Evidence pack export: per project questionnaire-style answers pulled from recorded qualification answers, personnel and roles, apportionment methods, R&D vs non-R&D breakdown, supporting time summary.
- Done when: a claim questionnaire can be mostly pre-filled from recorded data.

## Later ideas
- Issue tracker import.
- Multi-year comparison.
- Optional installable PWA.

## Engineering notes
- No build step as long as possible. Plain ES modules, tests with `node --test`.
- GitHub Pages deploy from the main branch root until a build is needed.
- Keep the data model versioned (`schemaVersion`) from day one.
