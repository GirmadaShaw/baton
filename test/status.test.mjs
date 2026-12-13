import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { status, openQuestions } from '../scripts/baton-status.mjs';
import { handlePrompt } from '../hooks/approval.mjs';
import { parse } from '../hooks/lib/frontmatter.mjs';
import { workspace, SPEC, writeSpec, tmpDir } from './helpers.mjs';

const next = (root, id) => status(root, id).next;

test('walks the stages from the files', () => {
  const root = workspace();
  assert.equal(next(tmpDir(), 't1'), 'error', 'no workspace');
  assert.equal(next(root, ''), 'error');
  assert.equal(next(root, 'Bad Id!'), 'error');
  assert.equal(next(root, 'missing'), 'error');
  assert.equal(next(root, 'T1'), 'intake');

  const p = writeSpec(root, 't1', SPEC('draft', '\n## Open questions\n- Q1: Cap?\n  - why: x\n  - A (Recommended): 50k\n- Q2: Where?\n\n'));
  assert.equal(next(root, 't1'), 'questions');
  writeSpec(root, 't1', SPEC('draft'));
  assert.equal(next(root, 't1'), 'intake');
  writeSpec(root, 't1', SPEC('changes-requested'));
  assert.equal(next(root, 't1'), 'intake-revise');
  writeSpec(root, 't1', SPEC('awaiting-approval'));
  assert.equal(next(root, 't1'), 'awaiting-approval');

  handlePrompt({ prompt: '/baton:run t1', cwd: root });
  handlePrompt({ prompt: 'build later', cwd: root });
  assert.equal(next(root, 't1'), 'on-hold');
  handlePrompt({ prompt: '/baton:build t1', cwd: root });
  assert.equal(next(root, 't1'), 'planner');

  const planFile = path.join(root, 'tickets', 't1', 'plan.md');
  fs.writeFileSync(planFile, '---\nstatus: in-progress\n---\n');
  assert.equal(next(root, 't1'), 'planner', 'invalid plan is re-planned');
  const hash = parse(fs.readFileSync(p, 'utf8')).spec_hash;
  const plan = (st) => `---\nspec_hash: ${hash}\nstatus: ${st}\n---\n## Tasks\n| ID | Repo | Title | ACs | Files | Depends on | Check |\n|---|---|---|---|---|---|---|\n| T1 | backend | x | AC-1 | src/a.mjs | — | npm test |\n## Progress\n- [ ] T1\n`;
  fs.writeFileSync(planFile, plan('in-progress'));
  assert.equal(next(root, 't1'), 'implement');
  fs.writeFileSync(planFile, plan('blocked'));
  assert.equal(next(root, 't1'), 'plan-blocked');
  fs.writeFileSync(planFile, plan('done'));
  assert.equal(next(root, 't1'), 'review');
  fs.writeFileSync(planFile, plan('ready').replace(hash, 'sha256:old'));
  assert.match(status(root, 't1').lines.join('\n'), /older version of the spec/);

  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('CSV', 'PDF'));
  assert.equal(next(root, 't1'), 'spec-changed');
});

test('openQuestions counts Q items only inside that section', () => {
  assert.equal(openQuestions('## Open questions\n- Q1: a\n  - A: x\n- Q2: b\n## Decisions\n- Q3 → y\n'), 2);
  assert.equal(openQuestions('## Decisions\n- Q1 → y\n'), 0);
});
