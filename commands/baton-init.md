---
description: Set up this folder as a Baton workspace repo (tickets/, CLAUDE.md, baton.config.json, .gitignore)
argument-hint: "[--project \"Project name\"]"
allowed-tools: Bash(node:*), Read
---
The Baton workspace scaffolder already ran in the current folder. Its output:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/init-workspace.mjs" . $ARGUMENTS`

Tell the person, in at most 5 short bullets:
- what was created or kept,
- the repos found and their check commands (from `baton.config.json`), and any repo with no checks that they need to fill in,
- that nothing was committed: they should review the changes and commit them in the workspace repo themselves.

If the output starts with "baton-init failed", explain the error in one line and stop. Do not edit any file and do not run git.
