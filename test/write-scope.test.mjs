import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluate } from '../hooks/guards/index.mjs';
import { handlePrompt } from '../hooks/approval.mjs';
import { workspace, SPEC, writeSpec, bash } from './helpers.mjs';
import { parse } from '../hooks/lib/frontmatter.mjs';

const decision = (input) => evaluate(input)?.decision ?? 'allow';
const write = (root, file, content, agent_type) => ({ tool_name: 'Write', tool_input: { file_path: file, content }, cwd: root, agent_type });

const PLAN = (hash) => `---
ticket: T1
spec_hash: ${hash}
status: ready
---
# Plan · T1
## Tasks
| ID | Repo | Title | ACs | Files | Depends on | Check |
|---|---|---|---|---|---|---|
| T1 | backend | Export | AC-1 | src/api/orders.mjs | — | npm test |
## Progress
- [ ] T1
`;

function approvedWorkspace() {
  const root = workspace();
  writeSpec(root, 't1', SPEC());
  handlePrompt({ prompt: '/baton:run t1', cwd: root });
  handlePrompt({ prompt: 'Approve & build', cwd: root });
  const hash = parse(fs.readFileSync(path.join(root, 'tickets', 't1', 'spec.md'), 'utf8')).spec_hash;
  return { root, hash, plan: path.join(root, 'tickets', 't1', 'plan.md'), spec: path.join(root, 'tickets', 't1', 'spec.md') };
}

test('intake may write only the active spec.md and never run shell', () => {
  const { root, spec } = approvedWorkspace();
  assert.equal(decision(write(root, spec, SPEC('awaiting-approval'), 'baton:intake')), 'allow');
  assert.equal(decision(write(root, 'tickets/t1/spec.md', SPEC('awaiting-approval'), 'baton:intake')), 'allow', 'relative path');
  assert.equal(decision(write(root, path.join(root, 'tickets', 't1', 'plan.md'), 'x', 'baton:intake')), 'deny');
  assert.equal(decision(write(root, path.join(root, 'backend', 'src', 'x.js'), 'x', 'baton:intake')), 'deny');
  assert.equal(decision(write(root, path.join(root, 'tickets', 't2', 'spec.md'), 'x', 'baton:intake')), 'deny', 'other ticket');
  assert.equal(decision({ ...bash('ls', root), agent_type: 'baton:intake' }), 'deny');
});

test('planner may write only a valid plan.md for the active ticket', () => {
  const { root, hash, plan, spec } = approvedWorkspace();
  assert.equal(decision(write(root, plan, PLAN(hash), 'baton:planner')), 'allow');
  const bad = evaluate(write(root, plan, PLAN('sha256:wrong'), 'baton:planner'));
  assert.equal(bad.decision, 'deny');
  assert.match(bad.reason, /spec_hash/);
  assert.equal(decision(write(root, plan, PLAN(hash).replace('AC-1 |', '|'), 'baton:planner')), 'deny', 'task without AC');
  assert.equal(decision(write(root, spec, SPEC(), 'baton:planner')), 'deny', 'cannot touch spec');
  assert.equal(decision(write(root, path.join(root, 'backend', 'a.js'), 'x', 'baton:planner')), 'deny', 'cannot touch code');
  assert.equal(decision({ ...bash('npm test', root), agent_type: 'baton:planner' }), 'deny');
  assert.equal(decision({ tool_name: 'Read', tool_input: { file_path: spec }, cwd: root, agent_type: 'baton:planner' }), 'allow');
});

test('planner Edit is validated on the resulting file', () => {
  const { root, hash, plan } = approvedWorkspace();
  fs.writeFileSync(plan, PLAN(hash));
  const edit = (from, to) => ({ tool_name: 'Edit', tool_input: { file_path: plan, old_string: from, new_string: to }, cwd: root, agent_type: 'baton:planner' });
  assert.equal(decision(edit('| Export |', '| Export endpoint |')), 'allow');
  assert.equal(decision(edit('npm test |', ' |')), 'deny', 'removing the check');
});

test('main session and other agents are not scoped by this guard', () => {
  const { root } = approvedWorkspace();
  assert.equal(decision(write(root, path.join(root, 'notes.md'), 'x')), 'allow');
  assert.equal(decision(write(root, path.join(root, 'notes.md'), 'x', 'general-purpose')), 'allow');
});
