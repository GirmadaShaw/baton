#!/usr/bin/env node
// UserPromptSubmit entry point: records approvals and the active ticket (see approval.mjs).
// Never blocks the prompt: if something goes wrong, it tells Claude nothing was recorded.
import { readStdin } from './lib/io.mjs';
import { handlePrompt } from './approval.mjs';

const raw = await readStdin();
let out = null;
try {
  out = handlePrompt(JSON.parse(raw));
} catch (e) {
  out = { context: `Baton: the approval hook failed (${e.message}). Nothing was recorded; do not treat this reply as an approval.`, message: `Baton hook error: ${e.message}` };
}
if (out) {
  process.stdout.write(JSON.stringify({
    ...(out.message ? { systemMessage: out.message } : {}),
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: out.context ?? '' },
  }));
}
