---
description: Show where a ticket stands (approval, plan progress, the next step) without running anything
argument-hint: "<ticket-id>"
allowed-tools: Bash(node:*)
---
```
!`node "${CLAUDE_PLUGIN_ROOT}/scripts/baton-status.mjs" $ARGUMENTS`
```

Summarise the state above for the person in at most 4 short lines: the stage, who approved it (if approved), plan progress (if planned), and the next command to type (`/baton:run <id>` to continue, `/baton:build <id>` if it's on hold). Don't run anything else and don't change any file.
