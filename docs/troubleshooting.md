---
title: Troubleshooting
nav_order: 9
---

# Troubleshooting and FAQ
{: .no_toc }

1. TOC
{:toc}

## Messages you may see

When a hook blocks something, the reason starts with **`Baton:`**. The agent usually fixes it by itself; these are the ones that need you.

| Message | What to do |
|---|---|
| `STOP: backend has uncommitted changes` | Commit or stash your own work in that repo, then run `/baton:run <id>` again. Baton won't mix your changes into its commits. |
| `STOP: backend: … not possible to fast-forward` | Your local `main` has diverged from `origin/main`. Sort it out in git, then run the command again. Nothing was forced. |
| `gate closed: … spec.md changed after it was approved` | Someone edited the spec. Run `/baton:run <id>` and approve again. |
| `gate closed: no active ticket` | Type `/baton:run <id>`; agents only work on the ticket you last started. |
| `… is approved but on hold` | You chose *build later*. Run `/baton:build <id>`. |
| Claude asks to approve every file edit and every `git status` | The workspace isn't trusted yet, so its `.claude/settings.json` is ignored. Start `claude` in the workspace folder and accept the **trust** dialog once. |
| `error: no baton.config.json found` | Start Claude Code in the workspace folder, or run `/baton:init` there. |
| `check "…" must be one of backend's configured checks` | Add the command to `repos.backend.checks` in `baton.config.json`, or ask for a re-plan. |
| `… is not in T2's file list` | The task needs a file the plan didn't list. The agent will pause with a question; answer it, or edit nothing and let it re-plan. |
| `Baton task-check hook failed` / `guard "…" failed` | A hook crashed, so the action was blocked to stay safe. Check `node --version` (22+), then report it. |

## FAQ

**Can I walk away while it builds?**
No. You approve every commit, so stay with the session. A small ticket takes a few approvals, a medium one about 5–8.

**I said "yes but change X". Why didn't it build?**
On purpose. Only a clear approval counts. Say `Change X`, wait for the new summary, then `Approve & build`.

**I closed Claude Code halfway. Is work lost?**
No. Run `/baton:run <id>` again. Baton reads `spec.md` and `plan.md` and carries on from the current task; existing `feature/<id>` branches are reused.

**Can I run two tickets at once?**
Not in v1: each repo can have only one branch checked out. Finish (or pause) one ticket first.

**Can I edit the code myself in the middle?**
Yes, between tasks, as long as you commit it yourself. Baton refuses to start a repo with uncommitted changes, so your work and its work never mix.

**Who opens the PRs?**
You do, after the QA report. Baton prints the push commands and the merge order.

**Does QA PASS mean it's safe to merge?**
No. The reviewer reads only the changed files. A thorough human PR review is still required.

**Where does my data go?**
Everything in the session (ticket text, code Claude reads) is sent to the model provider under your company's terms. Never paste secrets or customer personal data.
