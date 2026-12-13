---
title: Commands
nav_order: 5
---

# Commands
{: .no_toc }

Type these in a Claude Code session started in your workspace folder. Every command starts with `/baton:`.

## Cheat sheet

| Command | Use it to… |
|---|---|
| `/baton:init` | Set up a workspace folder for Baton (once per project) |
| `/baton:run <ticket>` | Start a ticket, or continue it from where it stopped |
| `/baton:build <ticket>` | Start building a ticket you approved with *build later* |
| `/baton:status <ticket>` | See where a ticket stands, without running anything |

`<ticket>` is the name of the ticket's folder under `tickets/`: a Jira key such as `sdpl-182`, or a short name such as `export-orders-csv`. Use lowercase letters, digits and hyphens.

1. TOC
{:toc}

---

## `/baton:init`

Sets up the current folder as a Baton workspace.

```
/baton:init
/baton:init --project "Orders Platform"
```

**What it does**
- Finds your code repos (sub-folders with `.git`) and guesses each repo's check commands from `package.json`, pytest, terraform or make.
- Creates or updates `baton.config.json`, `CLAUDE.md`, `.claude/settings.json`, the `ui-conventions` skill, `tickets/` and `.gitignore`.

**What it never does:** overwrite a file you wrote, or commit. Run it again after adding a repo; it merges into what's there.

**Example output**
```
- added repo backend (checks: npm run lint, npm run test)
- added repo frontend (checks: npm run lint, npm run test)
- added repo infra (checks: npm run test)
- created CLAUDE.md
- created .claude/settings.json (37 allow rules, edits accepted, bypass mode disabled, .env reads denied)
```

---

## `/baton:run <ticket>`

The main command. Starts a ticket, or picks it up where it stopped: Baton looks at the ticket's folder and runs the next step.

```
/baton:run export-orders-csv
```

| If the ticket folder has… | `/baton:run` will… |
|---|---|
| only `ticket.md` | have the intake agent write the refined ticket, `spec.md` |
| a `spec.md` with open questions | ask you the questions, one at a time |
| a `spec.md` waiting for approval | show you the summary; you reply in chat |
| an approved `spec.md`, no plan | have the planner agent write `plan.md` |
| a plan with tasks left | create the branches, then build one task per commit (each needs your yes) |
| a blocked plan | ask you the agent's question |
| all tasks committed | have the reviewer check the work and write `qa-report.md` |
| a QA report | show the result and the push / PR steps for you |

It also makes this ticket the **active ticket**: agents can only work on the ticket you last ran.

**Safe to run again at any time**, e.g. after closing Claude Code or after you answered a question.

---

## `/baton:build <ticket>`

For a ticket you approved with **Approve, build later**: starts the planner and building.

```
/baton:build export-orders-csv
```

If the refined ticket was edited after you approved it, Baton doesn't build. It asks you to review and approve it again with `/baton:run`.

---

## `/baton:status <ticket>`

Shows where a ticket stands, and the next command to type. Runs nothing and changes nothing.

```
/baton:status export-orders-csv
```

**Example**
> **export-orders-csv**: building, task 2 of 3 (backend · route `/orders/export`)
> Approved by Ada Lovelace on 13 Dec. 1 of 3 tasks committed.
> Next: `/baton:run export-orders-csv`

---

## Replies Baton understands

When Baton shows you a refined ticket, type one of these as your whole message:

| Type | Meaning |
|---|---|
| `Approve & build` (or `approve`, `yes`, `lgtm`) | Approve and start building now |
| `Approve, build later` (or `build later`) | Approve; start later with `/baton:build <ticket>` |
| `Change …`, e.g. `Change AC-3 to 5,000 rows` | The refined ticket is revised and shown again |

Anything else, such as `yes but…` or a question, is **not** an approval: Claude answers and asks again.

When a commit prompt appears:

| Choose | Result |
|---|---|
| **Yes** | Commit is made; the next task starts |
| **No** + a note, e.g. `use the existing CSV helper` | The agent changes the code and asks again |
| **No** + `stop` | The ticket pauses; `/baton:run <ticket>` continues later |

---

## For Baton maintainers

| Command | Does |
|---|---|
| `npm test` | Runs all hook tests (Node 22+) |
| `npm run sample -- --force` | Rebuilds the sample workspace |
| `claude plugin validate .` | Checks the plugin and marketplace files |
| `claude --plugin-dir .` | Runs Claude Code with your local copy of Baton |
