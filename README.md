# rd-timesheets

Time tracking for small software teams who claim the Irish R&D tax credit.

Open the live app: https://grayrobert.github.io/rd-timesheets/

> Status: early skeleton. Nothing here is production ready, and nothing here is tax advice.

## What it is

A static, fully client-side web app that records developer time against work items, decides (with a human in the loop) whether each work item qualifies as R&D, and produces the R&D vs non-R&D report that finance and tax advisers ask for at year end.

The core idea: qualification is a property of the work item (project, epic or ticket), not something each engineer re-picks on every time entry. Entries inherit the outcome. The year-end clean-up of mislabelled entries should stop existing.

## Why

Small teams usually track time in a general tool, then spend days at year end standardising entries by hand before a spreadsheet can total them. The claim itself rests on being able to show, per person, which hours were R&D and which were not, and why. A claim that visibly excludes routine work is more credible than one that does not. This project tries to make that discipline a by-product of normal work.

The focus is Irish R&D tax credit rules (Revenue guidance, Frascati-style five criteria). It is deliberately narrow so it can be done well.

## How it works (planned)

- Runs entirely in the browser. No backend of ours, no accounts.
- Data lives in a Google Sheet the user connects (Google Identity Services token client, `drive.file` scope), plus JSON export and import.
- Optional bring-your-own LLM API key to help draft qualification answers. The key stays in memory in the browser.
- Rules are enforced when an entry is made, not at year end.

See [docs/spec.md](docs/spec.md), [docs/frascati-flow.md](docs/frascati-flow.md), [docs/build-plan.md](docs/build-plan.md) and [docs/compliance-notes.md](docs/compliance-notes.md).

## Built AI-first

This project is built with heavy AI assistance, including the specs and the code. A human owns the decisions and reviews the output, but you should read it with that in mind and check anything that matters.

## Current state

Phase 1 is built and usable on one device:

- Timer and manual entry. Stopping a timer opens a prefilled entry so the rules run before anything is stored.
- Five categories only (R&D, Non-R&D, Interruption, Lunch, Off). The project decides the category and the billable flag. Lunch and leave are first-class.
- R&D-eligible projects need a work item. Qualification lives on the work item (engineer proposes, reviewer decides, versioned). Entries inherit the outcome.
- Live validation at entry time: overlaps, duplicates, midnight crossings, future dates, weekend and leave-day entries (need a reason), daily totals, one lunch per day.
- Roster, leave (generates the Off entry) and public holidays.
- Submit, review and lock periods, with an append-only audit trail and recorded reopen amendments.
- JSON export and import, entries CSV export (with a formula guard), local persistence in the browser.
- Unit tests with `node --test`.

Not yet: Google Sheets sync and the generated report (Phase 2), LLM suggestions, decided-cases library UI and evidence pack (Phase 3). Roles on this device are a convenience, not access control.

## Run locally

Any static server works:

```
python3 -m http.server 8000
```

Then open http://localhost:8000. It is plain ES modules, no build step. Run the tests with `node --test`.

On a phone: serve it from a computer on the same network and open that address.

## Disclaimer

Not tax or legal advice. Qualification decisions belong to the company and its advisers.
