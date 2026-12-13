---
title: Example walkthrough
nav_order: 6
---

# Example walkthrough: a cross-repo feature

This follows a real run on the sample project's `export-orders-csv` ticket, shortened. The commit prompt is illustrative; the other excerpts are from real runs.

## The pasted ticket

`tickets/export-orders-csv/ticket.md`:

```
Export orders to CSV

As an ops person I want to download the orders I'm looking at as a CSV so I can do
reconciliation in Excel. Should respect whatever filter is selected. Big exports have
been a problem before (timeouts), maybe cap it?
```

## Intake asks what matters

```
/baton:run export-orders-csv
```

The intake agent read the backend and frontend code, then asked four questions, one at a time, each with a recommendation:

> **Q1 · Row cap per export?** (why: past timeouts on big exports decide whether this must be server-side, and the limit sets the size)
> - **A (Recommended): 10,000 rows.** Over that, the API returns 413 with a "narrow the filter" message.
> - B: 50,000 rows. Same behaviour, higher ceiling. May need a longer timeout in `infra/services.json`.
> - C: No cap. The backend streams the CSV, and the 30s timeout still applies.

The answers land in the spec as decisions:

```markdown
## Decisions
- Q1 Maximum rows per export? → 10,000 rows; over that the backend returns 413 …
- Q2 Server- or browser-side CSV? → Server, new endpoint in backend `src/api/orders.mjs` …
- Q3 Apply the `minTotal` filter too? → No; export follows the status selector only …
- Q4 Which columns? → id, customer, status, total, createdAt …
```

## You approve

> **EXPORT-ORDERS-CSV · Export orders to CSV** (M · backend + frontend)
> - Export endpoint `GET /orders/export` reuses the status filter and caps exports at 10,000 rows (413 above that)
> - Export button in the orders toolbar downloads the CSV for the selected status
> - No infra changes; the 10,000-row cap is not yet timed against the 30s backend timeout
>
> Reply **Approve & build** · **Approve, build later** · **Change …**

You type `Approve & build`. The spec's frontmatter now reads:

```yaml
status: approved
approved_by: Ada Lovelace <ada@example.com>
approved_at: "2026-12-13T06:31:03.353Z"
spec_hash: "sha256:b5af22c3…"
```

## The plan

```markdown
| ID | Repo     | Title                                        | ACs                          | Files                                                            | Depends on | Check                                   |
|----|----------|----------------------------------------------|------------------------------|------------------------------------------------------------------|------------|-----------------------------------------|
| T1 | backend  | Export logic, CSV builder, 10,000-row limit  | AC-1, AC-2, AC-4, AC-5, AC-6 | src/api/orders.mjs, test/orders.test.mjs                         | —          | npm run lint; npm run test              |
| T2 | backend  | Route `/orders/export` and CSV headers       | AC-1, AC-5, AC-6             | src/server.mjs, test/orders.test.mjs                             | T1         | npm run lint; npm run test              |
| T3 | frontend | Export button in the orders toolbar          | AC-3, AC-6                   | src/api.mjs, src/orders/OrdersToolbar.mjs, test/toolbar.test.mjs | T2         | npm run lint; npm run test; screenshot  |
```

Backend first, then frontend. The planner also noticed that an empty status filter ("All") currently matches nothing, and told the implementer how to handle it.

## Three commit approvals

For each task you get one prompt like this (illustrative):

```
T1/3 · backend — Export logic with a 10,000-row limit
• Adds exportOrders(): status filter only, CSV with quoting (AC-1, AC-2)
• Careful: over 10,000 rows returns 413 before any body is sent (AC-5)
• Tests: 4 new in test/orders.test.mjs, all passing

Commit: feat(api): export filtered orders as CSV  (2 files changed, 74 insertions(+))
Checks passed (run by Baton): npm run lint, npm run test
Approve? (No + a note = change …)
```

## The QA report

From the same kind of run (`raise-backend-timeout`, the infra chore):

```markdown
---
ticket: RAISE-BACKEND-TIMEOUT
merge_order: [infra]
date: 2026-12-13
verdict: READY FOR QA
---

## Tested
| # | What | Steps | Expected | Result | Evidence |
|---|---|---|---|---|---|
| 1 | AC-1 Timeout is 60 | Open `infra/services.json` | `backend.limits.requestTimeoutSeconds` is 60 | Pass | infra/services.json:8 |
| 2 | AC-2 No other value changes | Diff `main..feature/raise-backend-timeout` in infra | Only the timeout line differs | Pass | git diff: one line, 30 → 60 |
| 3 | AC-3 infra tests pass | `cd infra && npm run test` | Validator passes | Pass | "services.json ok" |

## Please check manually
- Infra change: the backend timeout is now 60s in `infra/services.json`. Confirm the deploy config picks up the new value.
- The timeout applies to every backend route, not only reports. Confirm that is intended.

## Reviewer fixes
None.

QA PASS ≠ safe to merge — the human PR review is still required.
```

## You finish

```
git -C backend push -u origin feature/export-orders-csv
git -C frontend push -u origin feature/export-orders-csv
```

Open one PR per repo into `stage`, link them to each other, and merge backend first.
