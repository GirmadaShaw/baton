---
title: Run a ticket
nav_order: 4
---

# Run a ticket
{: .no_toc }

1. TOC
{:toc}

## 1. Paste the ticket

Make a folder for the ticket under `tickets/`, named after its Jira key in **lowercase** (or a short name like `export-orders-csv` if there's no key), and paste the ticket text, unchanged, into `ticket.md`:

```
tickets/sdpl-182/ticket.md
```

- No template and no required fields; a vague ticket is fine.
- Add screenshots or notes to the folder if you like ("I think this is frontend only").
- **Never paste secrets, credentials or customer data.** Redact logs first.
- Agents never edit `ticket.md`; it stays the original record.

## 2. Start Baton

```
/baton:run sdpl-182
```

Baton always works out where the ticket stands from its files, so you can run the same command again at any time to **resume**. To just look, without running anything: `/baton:status sdpl-182`.

## 3. Answer questions (if any)

The **intake agent** reads the ticket and the code, then writes `spec.md`, a one-page refined ticket with numbered acceptance criteria (`AC-1`, `AC-2`, …). If something important is unknown, it asks: at most 2 questions for a small ticket, 5 for bigger ones, one at a time, each with a **Recommended** option.

## 4. Approve the refined ticket

You'll see something like:

> **SDPL-182 · Export filtered orders as CSV** (M · backend + frontend)
> - New export endpoint reusing the existing order filters
> - One Export button on Orders; over 10k rows is refused
> - No infra or database changes
>
> Full refined ticket: `tickets/sdpl-182/spec.md`
> Reply **Approve & build** · **Approve, build later** · **Change …**

**Type your reply as a normal message:**

| You type | What happens |
|---|---|
| `Approve & build` (or `approve`, `yes`, `lgtm`) | Approval is recorded with your git name and the time; building starts |
| `Approve, build later` (or `build later`) | Approved but on hold. Start later with `/baton:build sdpl-182` |
| `Change …` (e.g. `Change AC-3 to 5,000 rows`) | The intake agent revises the spec and asks again |
| Anything else (e.g. `yes but …`, a question) | **Not** an approval. Claude answers and asks again |

{: .important }
Only your typed message counts. A hook records it into `spec.md`. If anyone edits the spec afterwards, the approval no longer applies and you're asked again.

## 5. The plan (for information)

The **planner agent** writes `plan.md`: small tasks in a safe order (infra → backend → frontend, shared things first), each with its ACs, the exact files it may touch, and the check that proves it. You see a 3-line summary. There's nothing to approve here; type **stop** if it looks wrong.

## 6. Approve each commit

Baton creates a `feature/sdpl-182` branch in each repo the ticket touches (from an up-to-date `main`). The **implementer agent** then does one task at a time. Before each commit, Baton itself checks the commit (right files, right branch, message format) and runs the task's checks. Only then does it ask you:

```
T2/3 · backend — Stream filtered orders as CSV
• Adds GET /orders/export, reusing the existing order filters (AC-1, AC-2)
• Careful: over 10,000 rows returns 413 and no file (AC-3)
• Tests: 6 new, all passing; no other endpoint changed

Commit: feat(api): stream filtered orders as CSV  (3 files changed, 120 insertions(+))
Checks passed (run by Baton): npm run lint, npm run test
Approve? (No + a note = change …)
```

- **Yes**: the commit is made, then the next task starts.
- **No, with a note** (e.g. "use the existing CSV helper"): the agent changes it and asks again.
- **No, with "stop"**: the ticket pauses with a question in `plan.md`; run `/baton:run sdpl-182` to continue.

The three points always answer: *what changed*, *what to be careful about*, *how it was checked*.

## 7. Review and QA report

The **reviewer agent** (a different model) checks each AC against the changed files, runs every touched repo's checks, and may make **small** fixes. Each fix is approved like any commit. It writes `qa-report.md` for testers: what was tested, the steps, the evidence, and what still needs a manual check.

## 8. Push and open the PRs (you)

Baton finishes with something like:

> **SDPL-182 · QA: READY FOR QA** — 3 tested, 2 to check manually, 1 reviewer fix
> **Next, by you:** push and open one PR per repo into `stage`, merging in this order: backend, frontend
> - `git -C backend push -u origin feature/sdpl-182`
> - `git -C frontend push -u origin feature/sdpl-182`

Open one PR per repo into `stage`. In each PR description, link the ticket and the other PRs, and paste the QA report's "Tested" and "Please check manually" sections. Merge in the order shown.

{: .warning }
**QA PASS ≠ safe to merge.** The reviewer reads only the files the ticket changed; a change can still break a caller elsewhere. Every PR needs a human review.

## Where everything ends up

```
tickets/sdpl-182/
├── ticket.md        # what you pasted (never edited)
├── spec.md          # refined ticket + your approval record
├── plan.md          # tasks, progress with commit shas, decisions
├── evidence/        # screenshots, test output
└── qa-report.md     # for QA testers
```

Every commit carries `Refs: SDPL-182`, so `git log --grep "Refs: SDPL-182"` finds a ticket's work in any repo.
