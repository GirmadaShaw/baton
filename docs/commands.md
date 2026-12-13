---
title: Commands
nav_order: 5
---

# Commands
{: .no_toc }

Plugin commands are typed in a Claude Code session started in the workspace folder. Claude Code names plugin commands `/<plugin>:<command>`, so they're `/baton:…`.

1. TOC
{:toc}

## `/baton:baton-init`

Sets up the current folder as a Baton workspace.

```
/baton:baton-init
/baton:baton-init --project "Orders Platform"
```

| Does | Doesn't |
|---|---|
| Finds code repos (sub-folders with `.git`), guesses their check commands from `package.json`, pytest, terraform or make | Overwrite any file you wrote |
| Writes or updates `baton.config.json`, `CLAUDE.md`, `.claude/settings.json`, `tickets/`, `.gitignore`, the `ui-conventions` skill | Commit anything |

Safe to run again after adding a repo: it merges into what's there.

## `/baton:baton <ticket-id>`

Runs or resumes a ticket. Baton reads the ticket folder, works out the next stage and runs it:

| State of the ticket | What runs next |
|---|---|
| Only `ticket.md` | Intake agent writes `spec.md` |
| `spec.md` has open questions | You're asked them, one at a time |
| `spec.md` awaiting approval | You're shown the summary; reply in chat |
| Approved, no plan | Planner agent writes `plan.md` |
| Plan ready / in progress | Branch setup, then the implementer, one task per commit |
| Plan blocked | You're asked the agent's question |
| All tasks committed | Reviewer agent: fixes + `qa-report.md` |
| QA report written | Summary + the push / PR steps for you |

```
/baton:baton sdpl-182
```

Running the command also makes that ticket the **active ticket**. Agents can only work on the active ticket.

## `/baton:baton <ticket-id> build`

Starts a ticket you approved with **Approve, build later**. If the spec changed since you approved it, Baton asks you to approve again instead.

```
/baton:baton sdpl-182 build
```

## Replies Baton understands

Typed as your whole message while a refined ticket is waiting for approval:

| Reply | Meaning |
|---|---|
| `Approve & build`, `approve`, `yes`, `lgtm`, `ok` | Approve and start building |
| `Approve, build later`, `build later`, `hold` | Approve, start later with `… build` |
| `Change …`, `No …`, `Edit …` | Request changes; the spec is revised |

In commit prompts: **Yes** approves; **No** with a note sends the note back as a change request; **No** with "stop" pauses the ticket.

## Helper scripts (optional)

These are what the command uses internally; you can run them yourself from the workspace folder to see where things stand. Replace `<baton>` with the plugin folder (or your clone of the Baton repo).

| Command | Shows |
|---|---|
| `node <baton>/scripts/baton-status.mjs sdpl-182` | Stage, approval, plan progress, the next step |
| `node <baton>/scripts/review-scope.mjs sdpl-182` | Per repo: branch, the ticket's commits and changed files, checks |
| `node <baton>/scripts/branch-setup.mjs sdpl-182` | Creates/resumes `feature/sdpl-182` in each touched repo (stops on uncommitted changes) |

Example `baton-status.mjs` output:

```
ticket: sdpl-182
workspace: /home/ada/project
repos in workspace: infra, backend, frontend
active ticket: sdpl-182
spec.md: status approved; type feature; size M; repos backend, frontend; open questions 0
gate: open (sdpl-182 approved by Ada Lovelace <ada@example.com>)
plan.md: status in-progress; tasks 3; committed 1; current T2 (working)
next: implement
```

## For Baton maintainers

| Command | Does |
|---|---|
| `npm test` | Runs all hook tests (Node 22+) |
| `npm run sample -- --force` | Rebuilds the sample workspace |
| `claude plugin validate .` | Validates the plugin and marketplace manifests |
| `claude --plugin-dir .` | Runs Claude Code with your local copy of Baton |
