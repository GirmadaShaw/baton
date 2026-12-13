#!/usr/bin/env node
// SubagentStop entry point: runs the implementer's task check (see task-check.mjs).
import { readStdin } from './lib/io.mjs';
import { onImplementerStop } from './task-check.mjs';

const raw = await readStdin();
let out = null;
try {
  out = onImplementerStop(JSON.parse(raw));
} catch (e) {
  out = { note: `Baton task-check hook failed: ${e.message}` };
}
if (out?.block) process.stdout.write(JSON.stringify({ decision: 'block', reason: `Baton: ${out.block}` }));
else if (out?.note) process.stdout.write(JSON.stringify({ systemMessage: out.note }));
