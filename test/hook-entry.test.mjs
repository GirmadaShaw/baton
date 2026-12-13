// Runs the real hook script the way Claude Code does: JSON on stdin, JSON on stdout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const hook = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'pre-tool-use.mjs');
const run = (stdin) => execFileSync(process.execPath, [hook], { input: stdin, encoding: 'utf8' });

test('denies with the PreToolUse JSON shape', () => {
  const out = JSON.parse(run(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'rm -rf /' }, cwd: process.cwd() })));
  assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /^Baton: rm -rf/);
});

test('prints nothing for an allowed call', () => {
  assert.equal(run(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: process.cwd() })), '');
});

test('fails closed on unreadable input', () => {
  const out = JSON.parse(run('not json'));
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
});
