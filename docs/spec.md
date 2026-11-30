# Spec

Status: draft, early. Not tax advice.

## 1. Problem

Small software teams claiming the Irish R&D tax credit need to show, per person, how many hours were R&D and how many were not, with a defensible reason. In practice:

1. Engineers log time in a general tracker with a free-text description, a project, and one tag.
2. Tags are inconsistent, so someone senior spends days standardising entries by hand.
3. The data is exported to CSV, pasted into a spreadsheet built on pivot tables, and the formulas get fixed again.
4. When the tax authority asks questions, the written answers are produced separately from the time data, from memory.

Root cause: qualification is decided per time entry, by the person typing it, instead of once per piece of work by someone accountable for the decision.

## 2. Goals

- Qualification is decided on the work item. Time entries inherit it.
- Rules are enforced at the moment of entry.
- "Does not qualify" is a first-class result with a reason, so the exclusions are visible.
- The year-end report is generated, not assembled.
- The recorded qualification answers can later roll up into the written questionnaire and an evidence pack.
- Runs client side. The user owns the data.

## 3. Non-goals

- Payroll, invoicing, or general project management.
- Deciding qualification automatically. An LLM may suggest, a named human decides.
- Multi-tenant hosting or any server we operate.

## 4. Data model

All records are plain objects, stored as rows in a user-connected Google Sheet (one tab per type) and exportable as JSON.

### Project
- `id`, `name`, `financialYear`
- `field` (field of science or technology)
- `category` (basic research, applied research, experimental development)
- `rdStart`, `rdEnd` (end may be empty if ongoing)
- `lead` (person id)

### Work item (epic or ticket, belongs to a project)
- `key` (matches the issue tracker key), `title`, `projectId`, `parentKey`
- `qualification`: see [frascati-flow.md](frascati-flow.md). Fields: `status` (`qualifies`, `does_not_qualify`, `needs_review`), `version`, `reason`, `answers`, `decidedBy`, `decidedAt`, `caseRef`
- `billable` (boolean, inherited from project unless overridden)

### Tag
The tag is derived, never chosen on an entry. Mapping: work item `status` plus a project-level category. Typical derived values: `R&D`, `Non-R&D`, `Pending review`. A small controlled list of non-R&D categories (for example support, maintenance, meetings) is allowed so the non-R&D side is still analysable.

### Time entry
- `id`, `person`, `date`, `hours`, `description`, `itemKey`
- `billable` (inherited)
- `derivedTag` (computed from the item at the time of locking)
- `qualificationVersion` (the version of the item decision in force when the entry was locked)
- `periodId`

### Person (roster)
- `id`, `name`, `role`, `qualifications` (for the evidence pack), `fte`, `startDate`, `endDate`

### Leave and holidays
- `personId`, `date`, `type` (annual leave, public holiday, sick, other), `hours`
- Used for live validation: expected hours per day, over- and under-logging, entries on leave days.

### Period
- `id`, `from`, `to`, `status` (`open`, `submitted`, `locked`), `approvedBy`, `approvedAt`
- Locked periods are read-only. Changes need an explicit reopen that is itself recorded.

### Decided-cases library
- `id`, `pattern` (short description of a type of work), `outcome`, `reason`, `exampleKeys`, `decidedBy`, `decidedAt`
- Precedent: when a new item resembles a case, the tool shows the case and its reasoning.

## 5. Entry rules (enforced live)

- Item must exist and must not be `needs_review` unless the entry is explicitly parked as "pending". Pending entries block period lock.
- Hours between 0 and 24, in a configured increment (default 15 minutes).
- Per-day total compared with expected hours from roster and leave. Warn on large gaps, block over 24.
- No entries on leave days without an override reason.
- Description required and must not be only an issue key.
- Entries in a locked period are rejected.
- Backdating limit configurable. Older entries need a reason.

## 6. Reports

Phase 2 output, matching what finance consumes:
- Per person: R&D hours, Non-R&D hours, total, R&D percentage.
- Per project and per work item totals.
- Non-R&D broken down by category.
- Reconciliation checks: total hours vs expected hours, entries without a decision, entries on locked vs unlocked periods.

## 7. Architecture

- Static site (plain ES modules), deployable to GitHub Pages.
- Google Identity Services token client, `drive.file` scope only. Access token held in memory, never in localStorage.
- Sheets API called from the browser. Always write with `valueInputOption=RAW` so ticket titles and descriptions can never be interpreted as formulas. Also guard against leading `=`, `+`, `-`, `@` when exporting to CSV.
- Optional LLM calls use a user-supplied API key kept in memory. Send the minimum text needed. Make clear to the user what leaves the browser.
- Offline-first local copy with JSON export and import as the fallback and backup.
- Later: pull work items from an issue tracker through a user-supplied token, subject to the same in-memory rule.
