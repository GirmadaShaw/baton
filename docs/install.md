---
title: Install and set up
nav_order: 3
---

# Install and set up
{: .no_toc }

1. TOC
{:toc}

## What you need

| Requirement | Why |
|---|---|
| **Claude Code** with a company seat (Team, Enterprise or API) | Personal accounts must not be used for company code. |
| **Node.js 22 or newer** on your PATH | Baton's hooks are small Node scripts (no `npm install`). Check with `node --version`. |
| **git** | Baton creates branches and commits in each repo. |
| Your repos (e.g. `backend`, `frontend`, `infra`) cloned locally | One ticket can change all of them. |

Baton runs **locally** only. Hooks from a repo don't run in cloud sessions.

## 1. Install the plugin (once per person)

In a terminal:

```bash
claude plugin marketplace add GirmadaShaw/baton
claude plugin install baton@baton
```

Or inside a Claude Code session:

```
/plugin marketplace add GirmadaShaw/baton
/plugin install baton@baton
```

Check it's there: `claude plugin list` shows `baton@baton`.

To update later: `claude plugin marketplace update baton`, then restart Claude Code.

{: .note }
To try a local copy instead (for example while changing Baton itself), start Claude Code with `claude --plugin-dir <path to the baton folder>`.

## 2. Set up the workspace (once per project)

Baton works from a **workspace folder** that holds your repos side by side. The workspace is its own small git repo for tickets and shared settings. Your existing repos stay exactly as they are.

```
project/                      ← the workspace repo
├── baton.config.json         ← repos, their checks, branch rules
├── CLAUDE.md                 ← how the repos fit together
├── .claude/                  ← settings + skills for this project
├── tickets/                  ← one folder per ticket
├── backend/                  ← your existing repo (ignored by the workspace repo)
├── frontend/                 ← your existing repo
└── infra/                    ← your existing repo
```

1. Create the folder and clone your repos into it:
   ```bash
   mkdir project && cd project
   git clone <backend-url> backend
   git clone <frontend-url> frontend
   git clone <infra-url> infra
   ```
2. Start Claude Code in `project/` and run:
   ```
   /baton:baton-init
   ```
   It finds the repos, guesses each repo's check commands, and creates the files below. It never overwrites anything you wrote and never commits.
3. **Review `baton.config.json`** (see [Configuration](configuration.md)), especially each repo's `checks`. Baton only ever runs the commands listed there.
4. If you have a frontend, fill in `.claude/skills/ui-conventions/SKILL.md` (tokens, components, golden examples).
5. Commit the workspace and push it to a new, shared repo:
   ```bash
   git add -A && git commit -m "chore: set up Baton workspace"
   ```

What `/baton:baton-init` creates:

| File | What it is |
|---|---|
| `baton.config.json` | Base branch (`main`), PR target (`stage`), protected branches, repo order, each repo's checks |
| `CLAUDE.md` | A short description of the repos for the agents; add notes the code can't show |
| `.claude/settings.json` | Fewer routine prompts, bypass mode off, `.env` reads denied ([details](configuration.md#claudesettingsjson)) |
| `.claude/skills/ui-conventions/SKILL.md` | Template for your UI rules (only if there's a `frontend` repo) |
| `tickets/` | Where tickets go |
| `.gitignore` | Ignores the code repos, `work/` and Baton's run state |

## 3. Colleagues joining a project that already uses Baton

```bash
git clone <workspace-repo-url> project && cd project
git clone <backend-url> backend      # and the other repos, same folder names
claude plugin marketplace add GirmadaShaw/baton
claude plugin install baton@baton
```

Then start Claude Code in `project/`. That's it: the config, settings and skills come with the workspace repo.

## For IT: office-wide policy (optional)

`templates/managed-settings.example.json` in the Baton repo is an example of **managed settings**: rules nobody can override locally (bypass mode off, `.env` reads denied, shorter transcript retention). Review it with your security team before deploying it.
