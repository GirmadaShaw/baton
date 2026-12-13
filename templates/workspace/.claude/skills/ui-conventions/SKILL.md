---
name: ui-conventions
description: How UI is built in this project's frontend — design tokens, the component library, golden examples, and patterns not to copy. Use before creating or changing any frontend component, style or screen.
---

# UI conventions (fill this in for your project)

**Before writing UI: open the neighbouring components first, and import existing primitives. Don't rebuild them.**

## Design tokens
- Colours, spacing, typography: `frontend/<path to tokens file>`
- Never write raw colour values or pixel sizes in components; use the tokens.

## Component library
- Shared components live in `frontend/<path>`. Use these first:
  - `<Button>`: `frontend/<path>/Button.tsx`
  - `<Input>`: …
  - `<Modal>`: …

## Golden examples (copy these patterns)
1. `frontend/<path>/<WellBuiltScreen>.tsx`: layout, data loading, error state
2. `frontend/<path>/<WellBuiltForm>.tsx`: form, validation, i18n
3. `frontend/<path>/<WellBuiltTable>.tsx`: table, empty state, loading

## Don't copy (legacy, still in the code)
- `<old pattern>`: it's everywhere, but it's being replaced by `<new pattern>`.

## Evidence for QA
- For UI tasks, save a screenshot or the rendered output to `tickets/<id>/evidence/<task>-<what>.png`.

## Enforced by Baton
Rules that must never be broken belong in `baton.config.json` → `repos.frontend.bannedPatterns`, so a hook enforces them rather than this text, e.g.:
```json
{ "pattern": "#[0-9a-fA-F]{3,8}\\b", "files": ["src/**"], "except": ["src/ui/tokens.*"], "message": "use design tokens, not raw colours" }
```
