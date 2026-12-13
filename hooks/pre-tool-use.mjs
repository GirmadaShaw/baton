#!/usr/bin/env node
// PreToolUse entry point: runs every Baton guard on the tool call and prints
// the most restrictive answer (deny > ask > allow-by-silence). See guards/index.mjs.
import { readStdin, deny, preToolUseOutput } from './lib/io.mjs';
import { evaluate } from './guards/index.mjs';

const raw = await readStdin();
let result;
try {
  result = evaluate(JSON.parse(raw));
} catch (e) {
  result = deny(`could not process the hook input (${e.message}); the call was blocked to stay safe.`);
}
process.stdout.write(preToolUseOutput(result));
