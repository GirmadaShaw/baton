---
title: What is enforced
nav_order: 7
---

# What is enforced

Prompts shape what an agent *tries*; hooks decide what it *can* do. Every rule below is checked by a Baton hook on every tool call, so it holds even if an agent ignores its instructions. When a hook blocks something, the agent sees the reason and adjusts.

## Your consent

| Rule | How |
|---|---|
| Nothing is planned or built until **you** approve the refined ticket | Your typed reply is recorded into `spec.md` by a hook (with your git name, the time and a hash of the spec). Agents can't write those fields. |
| Editing the spec after approval cancels the approval | The hash no longer matches; the planner, implementer and reviewer are blocked until you approve again. |
| **Every commit** needs your yes | Every `git commit` triggers Claude Code's approval prompt, also inside agents. |
| You see what matters before approving | The prompt shows a 3-point summary, the commit message, the diff size, and which checks **Baton itself ran**. |

## What each agent may change

| Agent | May write | May not |
|---|---|---|
| Intake | `tickets/<id>/spec.md` of the active ticket | anything else; no shell commands |
| Planner | `tickets/<id>/plan.md` (and only a plan that passes the plan rules) | anything else; no shell commands |
| Implementer | the **current task's files** in that task's repo; plan progress; `evidence/` | other files, other repos, the plan's task list |
| Reviewer | files the ticket **already changed** (from git); `qa-report.md` | new files, unchanged files; fixes over ~30 lines |

## Before any commit by the implementer, Baton checks that…

- `plan.md` was updated first (the task is ticked);
- it's in the task's repo, on `feature/<id>`;
- only files from the task's file list are staged;
- the message is a Conventional Commit with `Refs:`, `Task:` and `Acceptance:` trailers;
- no `--amend`, `--no-verify`, or message files;
- **the task's checks pass** (Baton runs them itself).

## For everyone (agents and the main session)

| Blocked | Why |
|---|---|
| `git push --force` (any spelling), pushes to `main` / `stage`, `--mirror`, deleting remote branches | Protected branches only change through reviewed PRs |
| `rm -rf`, `Remove-Item -Recurse -Force`, `rd /s /q` | Irreversible |
| `DROP TABLE/DATABASE`, `TRUNCATE`, `dropdb`, `prisma migrate reset`, `db:drop`, `FLUSHALL` | Irreversible |
| Changing `tickets/<id>/ticket.md` | It's the original record |
| Reading `.env` / `.env.*` (`.env.example` is fine) | Secrets |

Agents also can't push, pull, rebase, merge, switch branches, stash or `reset --hard`. **You** push and open the PRs.

## Only configured checks run

Hooks run check commands, so they only run commands listed for the repo in `baton.config.json` (optionally with extra arguments, never with `;`, `&&`, `|` and the like). A plan can't make Baton run anything else.

## What is *not* covered

- The reviewer only reads changed files, so it can miss a broken caller elsewhere. **QA PASS ≠ safe to merge.**
- Shell guards are best-effort; an unusual script could still write a file. Human PR review is the backstop.
