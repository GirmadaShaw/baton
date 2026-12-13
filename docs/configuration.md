---
title: Configuration
nav_order: 8
---

# Configuration
{: .no_toc }

1. TOC
{:toc}

## `baton.config.json`

Lives in the workspace root; `/baton:baton-init` creates it. Hooks read it on every call.

```json
{
  "baseBranch": "main",
  "prTarget": "stage",
  "protectedBranches": ["main", "stage"],
  "repoOrder": ["infra", "backend", "frontend"],
  "repos": {
    "backend":  { "path": "backend",  "checks": ["npm run lint", "npm run test"] },
    "frontend": {
      "path": "frontend",
      "checks": ["npm run lint", "npm run test"],
      "bannedPatterns": [
        { "pattern": "#[0-9a-fA-F]{3,8}\\b", "files": ["src/**"], "except": ["src/ui/tokens.ts"],
          "message": "use design tokens, not raw colours" }
      ]
    },
    "infra":    { "path": "infra",    "checks": ["terraform validate"] }
  }
}
```

| Key | Meaning |
|---|---|
| `baseBranch` | Feature branches start from this, freshly pulled |
| `prTarget` | Where you open PRs (shown in the final message) |
| `protectedBranches` | Never pushed to. `main` and `stage` are always protected, even if removed here |
| `repoOrder` | Deploy and merge order. The planner orders tasks this way; the QA report lists merges this way |
| `repos.<name>.path` | Folder of the repo, relative to the workspace |
| `repos.<name>.checks` | The **only** commands Baton will run for that repo (lint, typecheck, test, build). A task's check may add arguments, e.g. `npm run test -- export` |
| `repos.<name>.bannedPatterns` | Optional regex rules for code agents write. `files` / `except` are globs relative to the repo; `flags` is optional (e.g. `"i"`) |

{: .note }
Get `checks` right: they're what "checks passed" in a commit prompt means. A repo with no checks gets commits with "No configured check to run".

## `.claude/settings.json`

`/baton:baton-init` adds these to the workspace settings (merging with any you have):

| Setting | Why |
|---|---|
| `permissions.defaultMode: "acceptEdits"` | Agents' file edits don't each need a click: hooks already limit *which* files, and you approve every commit. Change it to `"default"` if you prefer a prompt per edit. |
| `permissions.allow`: read-only git, `git add`, `cd`, each repo's checks | Routine steps don't prompt. `commit` and `push` are never in this list. |
| `permissions.disableBypassPermissionsMode: "disable"` | Nobody can switch off the approval prompts |
| `permissions.deny`: `Read(./**/.env)`, `Read(./**/.env.*)` | Second layer behind the `.env` hook |

## `CLAUDE.md` files

- **Workspace `CLAUDE.md`**: how the repos fit together, merge order, check commands. Keep it short; add only what an agent can't learn from the code.
- **Each repo's `CLAUDE.md`**: repo-specific notes, e.g. "old pattern X is everywhere, don't copy it".

Hard rules belong in hooks or `bannedPatterns`, not in `CLAUDE.md`. If a line keeps being ignored, make it a rule.

## `ui-conventions` skill

`.claude/skills/ui-conventions/SKILL.md` tells the implementer how your UI is built: token files, the component library, 2–3 "golden" components to copy, legacy patterns to avoid. Fill in the template once per project.

## Branches, commits, PRs

| Thing | Form |
|---|---|
| Ticket folder | `tickets/sdpl-182` (lowercase key) |
| Branch, in each touched repo | `feature/sdpl-182` |
| Commit | `feat(api): …` + trailers `Refs: SDPL-182`, `Task: T2/3`, `Acceptance: AC-1, AC-3` |
| Reviewer fix | `fix(review): …` + `Refs`, `Task: R1` |
| PRs | One per touched repo into `stage`, merged in `repoOrder` |
