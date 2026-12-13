---
description: Start building a ticket you approved with "Approve, build later"
argument-hint: "<ticket-id>"
allowed-tools: Bash(node:*), Read, Glob, Grep, Agent, AskUserQuestion, Skill
---
A hook has already handled this command: if the ticket was approved for later and its spec is unchanged, it is now approved for building.

Current state:

```
!`node "${CLAUDE_PLUGIN_ROOT}/scripts/baton-status.mjs" $ARGUMENTS`
```

- If the state ends with `next: planner`, `next: implement`, `next: plan-blocked` or `next: review`: tell the person in one line that building is starting, then continue exactly as `/baton:run $ARGUMENTS` would, by calling the Skill tool with skill `baton:run` and args `$ARGUMENTS`.
- If it ends with `next: on-hold` or `next: spec-changed`, or a Baton message says the spec changed: say the spec changed since approval and they need to run `/baton:run $ARGUMENTS` to review and approve it again. Stop.
- Anything else (`error`, `awaiting-approval`, `done`, …): show the relevant line and what to do next. Stop.
