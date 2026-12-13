---
title: Home
nav_order: 1
---

# Baton
{: .fs-9 }

Paste the ticket. Pass the baton.
{: .fs-6 .fw-300 }

Baton is a Claude Code plugin. You paste a ticket into a folder, type `/baton:run <ticket>`, and Claude Code agents work **one at a time** to turn it into:

1. a short **refined ticket** that you approve,
2. a **plan** of small tasks across backend, frontend and infra,
3. **one commit per task**, each one approved by you,
4. a short **QA report** that a tester can use.

Then you push the branches and open the PRs. A human still reviews every PR.

## How a ticket moves

```
you paste        intake agent        planner agent       implementer agent       reviewer agent
ticket.md   ──▶  spec.md        ──▶  plan.md        ──▶  1 commit per task  ──▶  small fixes + qa-report.md  ──▶  you open PRs
                 ▲ YOU APPROVE                           ▲ YOU APPROVE EACH      ▲ YOU APPROVE EACH FIX           ▲ HUMAN PR REVIEW
```

## What makes it safe

Every rule is **enforced by a hook**, not by asking the model nicely:

- Nothing is built until **you** type the approval; the agent can't approve itself.
- Every commit shows you a 3-point summary and waits for your **yes**.
- Each agent can only change its own files: the implementer only the files planned for the current task.
- Nobody can force-push, push to `main` or `stage`, `rm -rf`, drop a database, edit the pasted ticket or read `.env` files.

See [What is enforced](rules.md) for the full list.

## Start here

| I want to… | Go to |
|---|---|
| Try it in 10 minutes on a sample project | [Try it on the sample](try-it.md) |
| Set it up for my project | [Install and set up](install.md) |
| Run a ticket | [Run a ticket](run-a-ticket.md) |
| Look up a command | [Commands](commands.md) |
| See a full example | [Example walkthrough](walkthrough.md) |
| Fix something that stopped | [Troubleshooting](troubleshooting.md) |

## Three things to know first

1. **Stay with the session.** You approve every commit, so a ticket doesn't run unattended.
2. **Never paste secrets or customer data** into a ticket. Everything in the session is sent to the model provider.
3. **QA PASS ≠ safe to merge.** The reviewer only reads the files the ticket changed. The human PR review is the real safety net.
