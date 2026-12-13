---
title: Try it on the sample
nav_order: 2
---

# Try it on the sample project

Baton ships a generator for a tiny practice project: three toy repos (`backend`, `frontend`, `infra`) with lint and tests, plus three tickets. Nothing touches your real code.

## 1. Build the sample

```bash
git clone https://github.com/GirmadaShaw/baton.git
cd baton
npm run sample
```

You get `examples/sample-workspace/ws/project/` (and a `remotes/` folder that plays the part of GitHub). Re-run with `npm run sample -- --force` to start over.

## 2. Open it with Baton

```bash
cd examples/sample-workspace/ws/project
claude --plugin-dir ../../../..
```

## 3. Run a ticket

| Ticket folder | The ticket asks for… | Kind | Shows you |
|---|---|---|---|
| `raise-backend-timeout` | the backend timeout raised from 30s to 60s | small infra change | The whole flow in a few minutes: one task, one commit |
| `fix-all-status-filter` | the "All" status filter fixed (it shows no orders) | bug | A bug spec with *Current / Expected / Must not change* |
| `export-orders-csv` | an "Export CSV" button for the orders list | feature across backend + frontend | Questions, a 3-task plan, commits in two repos |

Start with:

```
/baton:run raise-backend-timeout
```

Then follow along: answer the question, reply **Approve & build**, and approve the commit prompt. [Run a ticket](run-a-ticket.md) explains each step.

Lost track? `/baton:status raise-backend-timeout` tells you where the ticket stands and what to type next.

## What to look at afterwards

- `tickets/raise-backend-timeout/spec.md`: the refined ticket and your approval record
- `tickets/raise-backend-timeout/plan.md`: the tasks and their commit shas
- `tickets/raise-backend-timeout/qa-report.md`: the report for testers
- `git -C infra log -1`: the commit, with `Refs:`, `Task:` and `Acceptance:` trailers
