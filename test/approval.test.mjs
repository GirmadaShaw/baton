import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseReply, handlePrompt } from '../hooks/approval.mjs';
import { parse, bodyHash } from '../hooks/lib/frontmatter.mjs';
import { readActive, gate } from '../hooks/lib/ticket.mjs';
import { workspace, SPEC, writeSpec } from './helpers.mjs';

test('parseReply accepts only unambiguous approvals', () => {
  for (const r of ['Approve & build', 'approve and build', 'Approve', 'yes', 'Yes!', 'LGTM', 'ok please', 'build it'])
    assert.equal(parseReply(r), 'approved', r);
  for (const r of ['Approve, build later', 'build later', 'hold', 'Approve & build later'])
    assert.equal(parseReply(r), 'approved-hold', r);
  for (const r of ['Change AC-2 to 10k rows', 'no, drop the button', 'changes: add XLSX'])
    assert.equal(parseReply(r), 'changes-requested', r);
  for (const r of ['yes but make it 10k rows', 'what does AC-3 mean?', 'approve it if tests pass', '', 'I approve of nothing'])
    assert.equal(parseReply(r), null, r);
});

const prompt = (root, text) => handlePrompt({ prompt: text, cwd: root }, new Date('2026-12-14T10:42:00Z'));

test('/baton:run <id> sets the active ticket; unknown ids are ignored', () => {
  const root = workspace();
  assert.equal(prompt(root, '/baton:run T1'), null);
  assert.equal(readActive(root).ticket, 't1');
  prompt(root, '/baton:run nope');
  assert.equal(readActive(root).ticket, 't1');
});

test('only run and build set the active ticket; status and old names do not', () => {
  const root = workspace();
  fs.mkdirSync(path.join(root, 'tickets', 't2'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tickets', 't2', 'ticket.md'), 'x');
  prompt(root, '/run t1');
  assert.equal(readActive(root).ticket, 't1', 'unprefixed /run works');
  for (const p of ['/baton:status t2', '/baton:baton t2', '/baton t2', 'please /baton:run t2']) {
    prompt(root, p);
    assert.equal(readActive(root).ticket, 't1', p);
  }
  prompt(root, '/baton:build t2');
  assert.equal(readActive(root).ticket, 't2');
});

test('approval is recorded from the reply with git identity and body hash', () => {
  const root = workspace();
  const p = writeSpec(root, 't1', SPEC());
  prompt(root, '/baton:run t1');
  const out = prompt(root, 'Approve & build');
  const fm = parse(fs.readFileSync(p, 'utf8'));
  assert.equal(fm.status, 'approved');
  assert.equal(fm.approved_by, 'Ada Lovelace <ada@example.com>');
  assert.equal(fm.approved_at, '2026-12-14T10:42:00.000Z');
  assert.equal(fm.spec_hash, bodyHash(SPEC()));
  assert.match(out.context, /planner/);
  assert.match(out.message, /approved & build/);
  assert.equal(gate(root, 't1').open, true);
});

test('build later holds; /baton:build <id> releases it unless the spec changed', () => {
  const root = workspace();
  const p = writeSpec(root, 't1', SPEC());
  prompt(root, '/baton:run t1');
  prompt(root, 'Approve, build later');
  assert.equal(parse(fs.readFileSync(p, 'utf8')).status, 'approved-hold');
  assert.equal(gate(root, 't1').open, false);

  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('CSV', 'XLSX'));
  const refused = prompt(root, '/baton:build t1');
  assert.match(refused.context, /NOT released/);
  assert.equal(parse(fs.readFileSync(p, 'utf8')).status, 'approved-hold');

  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('XLSX', 'CSV'));
  prompt(root, '/baton:build t1');
  assert.equal(parse(fs.readFileSync(p, 'utf8')).status, 'approved');
  assert.equal(gate(root, 't1').open, true);
});

test('change requests and other replies', () => {
  const root = workspace();
  const p = writeSpec(root, 't1', SPEC());
  prompt(root, '/baton:run t1');
  const other = prompt(root, 'yes but cap at 10k');
  assert.match(other.context, /NOT recorded/);
  assert.equal(parse(fs.readFileSync(p, 'utf8')).status, 'awaiting-approval');
  prompt(root, 'Change the cap to 10k rows');
  assert.equal(parse(fs.readFileSync(p, 'utf8')).status, 'changes-requested');
  assert.equal(prompt(root, 'yes'), null, 'not awaiting any more, nothing recorded');
  assert.equal(parse(fs.readFileSync(p, 'utf8')).status, 'changes-requested');
});

test('replies are ignored when no spec awaits approval or outside a workspace', () => {
  const root = workspace();
  writeSpec(root, 't1', SPEC('draft'));
  prompt(root, '/baton:run t1');
  assert.equal(prompt(root, 'yes'), null);
  assert.equal(handlePrompt({ prompt: 'yes', cwd: path.parse(root).root }), null);
});

test('editing the approved spec body closes the gate', () => {
  const root = workspace();
  const p = writeSpec(root, 't1', SPEC());
  prompt(root, '/baton:run t1');
  prompt(root, 'approve');
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('AC-1: Export downloads a CSV', 'AC-1: Export downloads a CSV and an XLSX'));
  const g = gate(root, 't1');
  assert.equal(g.open, false);
  assert.match(g.reason, /changed after it was approved/);
});

test('hook entry prints systemMessage and additionalContext', () => {
  const root = workspace();
  writeSpec(root, 't1', SPEC());
  const hook = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'user-prompt-submit.mjs');
  const run = (p) => execFileSync(process.execPath, [hook], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: p, cwd: root }), encoding: 'utf8' });
  assert.equal(run('/baton:run t1'), '');
  const out = JSON.parse(run('Approve & build'));
  assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(out.hookSpecificOutput.additionalContext, /recorded as approved/);
  assert.match(out.systemMessage, /t1 approved/);
});
