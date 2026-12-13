import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluate } from '../hooks/guards/index.mjs';
import { handlePrompt } from '../hooks/approval.mjs';
import { workspace, SPEC, writeSpec, bash } from './helpers.mjs';

const decision = (input) => evaluate(input)?.decision ?? 'allow';
const write = (root, file, content, agent_type) => ({ tool_name: 'Write', tool_input: { file_path: file, content }, cwd: root, agent_type });
const edit = (root, file, old_string, new_string, agent_type) => ({ tool_name: 'Edit', tool_input: { file_path: file, old_string, new_string }, cwd: root, agent_type });

test('agents may write spec.md but cannot approve it', () => {
  const root = workspace();
  handlePrompt({ prompt: '/baton:run t1', cwd: root }); // intake writes only the active ticket's spec
  const p = path.join(root, 'tickets', 't1', 'spec.md');
  assert.equal(decision(write(root, p, SPEC('draft'), 'baton:intake')), 'allow');
  assert.equal(decision(write(root, p, SPEC('awaiting-approval'), 'baton:intake')), 'allow');
  assert.equal(decision(write(root, p, SPEC('approved'), 'baton:intake')), 'deny');
  assert.equal(decision(write(root, p, SPEC('approved-hold'))), 'deny', 'main session too');
  assert.equal(decision(write(root, p, SPEC('awaiting-approval').replace('approved_by:', 'approved_by: Ada'), 'baton:intake')), 'deny');
  assert.equal(decision(write(root, p, SPEC('awaiting-approval').replace('spec_hash:', 'spec_hash: sha256:x'), 'baton:intake')), 'deny');

  writeSpec(root, 't1', SPEC());
  assert.equal(decision(edit(root, p, 'status: awaiting-approval', 'status: approved', 'baton:intake')), 'deny');
  assert.equal(decision(edit(root, p, 'AC-1: Export', 'AC-1: Export filtered', 'baton:intake')), 'allow');
  assert.equal(decision({ tool_name: 'MultiEdit', tool_input: { file_path: p, edits: [{ old_string: 'S\n', new_string: 'M\n' }, { old_string: 'approved_by:', new_string: 'approved_by: me' }] }, cwd: root }), 'deny');
});

test('after approval, agents may clear the record (reset) but not forge a new one', () => {
  const root = workspace();
  const p = writeSpec(root, 't1', SPEC());
  handlePrompt({ prompt: '/baton:run t1', cwd: root });
  handlePrompt({ prompt: 'Approve & build', cwd: root });
  const approved = fs.readFileSync(p, 'utf8');
  const by = /approved_by: (.*?)\s{2,}#/.exec(approved)[1];
  assert.equal(decision(edit(root, p, `approved_by: ${by}`, 'approved_by:', 'baton:intake')), 'allow', 'clearing is allowed');
  assert.equal(decision(edit(root, p, `approved_by: ${by}`, 'approved_by: Mallory', 'baton:intake')), 'deny');
  assert.equal(decision(edit(root, p, 'AC-1: Export downloads a CSV', 'AC-1: changed', 'baton:intake')), 'allow', 'body edits allowed; the gate closes instead');
});

test('shell writes to spec.md and .baton/ are denied', () => {
  const root = workspace();
  writeSpec(root, 't1', SPEC());
  for (const cmd of ["sed -i 's/awaiting-approval/approved/' tickets/t1/spec.md", 'echo x > tickets/t1/spec.md', 'echo {} > .baton/active.json', 'rm .baton/active.json'])
    assert.equal(decision(bash(cmd, root)), 'deny', cmd);
  assert.equal(decision(write(root, path.join(root, '.baton', 'active.json'), '{"ticket":"t2"}', 'baton:implementer')), 'deny');
  assert.equal(decision(bash('cat tickets/t1/spec.md', root)), 'allow');
});

test('the gate blocks planner/implementer/reviewer writes until approved', () => {
  const root = workspace();
  const p = writeSpec(root, 't1', SPEC());
  const plan = path.join(root, 'tickets', 't1', 'plan.md');
  for (const agent of ['baton:planner', 'baton:implementer', 'baton:reviewer', 'implementer'])
    assert.equal(decision(write(root, plan, 'x', agent)), 'deny', `${agent} with no active ticket`);

  handlePrompt({ prompt: '/baton:run t1', cwd: root });
  assert.equal(decision(write(root, plan, 'x', 'baton:planner')), 'deny', 'awaiting approval');
  assert.equal(decision({ ...bash('npm test', root), agent_type: 'baton:implementer' }), 'deny', 'shell too');
  assert.equal(decision({ tool_name: 'Read', tool_input: { file_path: p }, cwd: root, agent_type: 'baton:planner' }), 'allow', 'reading is fine');
  assert.equal(decision(write(root, p, SPEC('draft'), 'baton:intake')), 'allow', 'intake is not gated');
  assert.equal(decision(write(root, plan, 'x')), 'allow', 'main session is not gated');

  handlePrompt({ prompt: 'Approve & build', cwd: root });
  // Open gate: any refusal now comes from plan validation, not from the gate.
  const gated = (input) => /gate closed/.test(evaluate(input)?.reason ?? '');
  assert.equal(gated(write(root, plan, 'x', 'baton:planner')), false, 'approved');

  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('CSV', 'PDF'));
  assert.equal(gated(write(root, plan, 'x', 'baton:planner')), true, 'spec changed after approval');
});
