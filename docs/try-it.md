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

| Ticket | Kind | What it exercises |
|---|---|---|
| `demo-3` | tiny infra chore | The whole flow in a few minutes; one task, one commit |
| `demo-2` | bug | Bug spec with Current / Expected / Must not change |
| `demo-1` | cross-repo feature | Questions, a 3-task plan across backend and frontend |

Start with:

```
/baton:baton demo-3
```

Then follow along: answer the question, reply **Approve & build**, and approve the commit prompt. [Run a ticket](run-a-ticket.md) explains each step.

## What to look at afterwards

- `tickets/demo-3/spec.md`: the refined ticket and your approval record
- `tickets/demo-3/plan.md`: the tasks and their commit shas
- `tickets/demo-3/qa-report.md`: the report for testers
- `git -C infra log -1`: the commit, with `Refs:`, `Task:` and `Acceptance:` trailers
