import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluate } from '../hooks/guards/index.mjs';
import { setupBranches } from '../scripts/branch-setup.mjs';
import { onImplementerStop } from '../hooks/task-check.mjs';
import { buildFixture, git, bash, MSG } from './helpers.mjs';

const IMPL = 'baton:implementer';
const asImpl = (input) => ({ ...input, agent_type: IMPL, agent_id: 'a1' });
const res = (input) => evaluate(input) ?? { decision: 'allow-by-silence', reason: '' };
const writeAs = (root, file, content = 'x') => asImpl({ tool_name: 'Write', tool_input: { file_path: file, content }, cwd: root });
const tick = (planFile, line) => fs.writeFileSync(planFile, fs.readFileSync(planFile, 'utf8').replace('- [ ] T1', line));
const SUMMARY = 'Export orders\n- Adds export of filtered orders (AC-1)\n- Careful: nothing else changed\n- Check: node check.mjs passes\n';

test('branch setup: creates, resumes, refuses dirty trees and closed gates', async () => {
  const { root, be } = await buildFixture();
  fs.writeFileSync(path.join(be, 'dirty.txt'), 'x');
  let r = setupBranches(root, 't1');
  assert.equal(r.ok, false);
  assert.match(r.lines.join('\n'), /STOP: backend has uncommitted changes/);
  fs.rmSync(path.join(be, 'dirty.txt'));

  r = setupBranches(root, 'T1');
  assert.equal(r.ok, true, r.lines.join('\n'));
  assert.match(r.lines[0], /backend: created feature\/t1 from an up-to-date main/);
  assert.equal(git(be, 'rev-parse', '--abbrev-ref', 'HEAD'), 'feature/t1');

  git(be, 'checkout', '-q', 'main');
  r = setupBranches(root, 't1');
  assert.match(r.lines[0], /resumed existing feature\/t1/);
  assert.equal(git(be, 'rev-parse', '--abbrev-ref', 'HEAD'), 'feature/t1');

  const spec = path.join(root, 'tickets', 't1', 'spec.md');
  fs.writeFileSync(spec, fs.readFileSync(spec, 'utf8').replace('Columns match', 'Columns differ'));
  r = setupBranches(root, 't1');
  assert.match(r.lines.join('\n'), /STOP: gate closed/);
});

test('task scope: only the current task\'s files, plan progress, evidence and summary', async () => {
  const { root, be, planFile, ticketDir } = await buildFixture();
  setupBranches(root, 't1');
  assert.equal(res(writeAs(root, path.join(be, 'src', 'a.mjs'))).decision, 'allow-by-silence');
  assert.equal(res(writeAs(root, path.join(be, 'test', 'deep', 'a.test.mjs'))).decision, 'allow-by-silence');
  assert.match(res(writeAs(root, path.join(be, 'src', 'b.mjs'))).reason, /not in T1's file list/, 'T2 file before T2');
  assert.match(res(writeAs(root, path.join(root, 'frontend', 'x.mjs'))).reason, /works in the backend repo only/);
  assert.equal(res(writeAs(root, path.join(ticketDir, 'evidence', 'T1.png'))).decision, 'allow-by-silence');
  assert.equal(res(writeAs(root, path.join(ticketDir, '.baton', 'commit.md'))).decision, 'allow-by-silence');

  const plan = fs.readFileSync(planFile, 'utf8');
  const edit = (from, to) => asImpl({ tool_name: 'Edit', tool_input: { file_path: planFile, old_string: from, new_string: to }, cwd: root });
  assert.equal(res(edit('- [ ] T1', '- [x] T1 · backend · pending')).decision, 'allow-by-silence');
  assert.equal(res(edit('status: ready', 'status: blocked')).decision, 'allow-by-silence');
  assert.match(res(edit('src/b.mjs', 'src/**')).reason, /tasks table in plan.md is fixed/);
  assert.match(res(edit('status: ready', 'status: approved')).reason, /plan status must be/);
  assert.ok(plan);

  for (const cmd of ['git -C backend push origin feature/t1', 'git -C backend checkout main', 'git -C backend switch main', 'git -C backend reset --hard HEAD~1', 'git -C backend stash', 'git -C backend rebase main', 'git -C backend branch -D x'])
    assert.equal(res(asImpl(bash(cmd, root))).decision, 'deny', cmd);
  for (const cmd of ['git -C backend status', 'git -C backend diff', 'git -C backend checkout -- src/a.mjs', 'git -C backend add src/a.mjs'])
    assert.equal(res(asImpl(bash(cmd, root))).decision, 'allow-by-silence', cmd);
});

test('commit approval: every precondition is checked before asking', async () => {
  const { root, be, planFile, ticketDir } = await buildFixture();
  setupBranches(root, 't1');
  fs.writeFileSync(path.join(be, 'src', 'a.mjs'), 'export const a = 2;\n');
  git(be, 'add', 'src/a.mjs');
  const commit = (m = MSG, extra = '') => res(asImpl(bash(`git -C backend commit ${extra} ${m}`, root)));

  assert.match(commit().reason, /update plan.md first/);
  tick(planFile, '- [x] T1 · backend · pending');
  assert.match(commit().reason, /\.baton\/commit\.md/);
  fs.mkdirSync(path.join(ticketDir, '.baton'), { recursive: true });
  fs.writeFileSync(path.join(ticketDir, '.baton', 'commit.md'), 'Export\n- one\n- two\n');
  assert.match(commit().reason, /exactly 3/);
  fs.writeFileSync(path.join(ticketDir, '.baton', 'commit.md'), SUMMARY);

  assert.match(commit('-m "export orders" -m "Refs: T1\nTask: T1/2\nAcceptance: AC-1"').reason, /Conventional Commit/);
  assert.match(commit('-m "feat: x" -m "Refs: T1\nTask: T2/2\nAcceptance: AC-1"').reason, /Task: T1\/2/);
  assert.match(commit(MSG, '--amend').reason, /amend/);
  assert.match(commit(MSG, '--no-verify').reason, /no-verify/);
  assert.match(res(asImpl(bash('git -C backend commit -F msg.txt', root))).reason, /-m/);
  assert.match(res(asImpl(bash(`git -C backend commit ${MSG} && git -C backend commit ${MSG}`, root))).reason, /one git commit per command/);

  fs.writeFileSync(path.join(be, 'src', 'b.mjs'), 'export const b = 1;\n');
  git(be, 'add', 'src/b.mjs');
  assert.match(commit().reason, /outside T1's file list.*src\/b\.mjs/s);
  git(be, 'reset', '-q', 'src/b.mjs');

  fs.writeFileSync(path.join(be, 'FAIL'), '');
  assert.match(commit().reason, /checks fail.*FAIL present/s);
  fs.rmSync(path.join(be, 'FAIL'));

  git(be, 'checkout', '-q', '-b', 'other');
  assert.match(commit().reason, /branch feature\/t1/);
  git(be, 'checkout', '-q', 'feature/t1');

  const ok = commit();
  assert.equal(ok.decision, 'ask');
  assert.match(ok.reason, /^T1\/2 · backend — Export orders/);
  assert.match(ok.reason, /• Adds export of filtered orders \(AC-1\)/);
  assert.match(ok.reason, /Commit: feat\(api\): export orders/);
  assert.match(ok.reason, /Checks passed \(run by Baton\): node check\.mjs/);
  assert.match(res(asImpl(bash(`git commit ${MSG}`, be))).reason ?? '', /T1\/2 · backend/, 'cwd inside the repo works too');
});

test('bookkeeping commits in the workspace repo need no extra approval; others ask', async () => {
  const { root, planFile } = await buildFixture();
  tick(planFile, '- [x] T1 · backend · a1b2c3d · 2026-12-14 10:42');
  git(root, 'add', 'tickets/t1/plan.md');
  assert.equal(res(asImpl(bash('git commit -m "chore(baton): T1 T1 progress"', root))).decision, 'allow');
  fs.writeFileSync(path.join(root, 'notes.md'), 'x');
  git(root, 'add', 'notes.md');
  assert.equal(res(asImpl(bash('git commit -m "chore: notes"', root))).decision, 'deny', 'implementer may not commit other workspace files');
  assert.equal(res(bash('git commit -m "chore: notes"', root)).decision, 'ask', 'main session commit');
});

test('task check on stop: unfinished commit, failing check, pass, blocked', async () => {
  const { root, be, planFile } = await buildFixture();
  const stop = () => onImplementerStop({ agent_type: IMPL, agent_id: 'run1', cwd: root });
  assert.equal(stop(), null, 'nothing committed yet');
  tick(planFile, '- [x] T1 · backend · pending');
  assert.match(stop().block, /ticked in plan.md but not committed/);
  fs.writeFileSync(planFile, fs.readFileSync(planFile, 'utf8').replace('pending', 'a1b2c3d · 2026-12-14'));
  assert.equal(stop(), null, 'check passes');
  fs.writeFileSync(path.join(be, 'FAIL'), '');
  assert.match(stop().block, /T1's check failed.*FAIL present/s);
  assert.ok(stop().note, 'after 2 blocks it stops blocking and notes instead');
  fs.writeFileSync(planFile, fs.readFileSync(planFile, 'utf8').replace('status: ready', 'status: blocked'));
  assert.equal(onImplementerStop({ agent_type: IMPL, agent_id: 'run2', cwd: root }), null, 'blocked plan may stop');
  assert.equal(onImplementerStop({ agent_type: 'baton:planner', cwd: root }), null, 'only the implementer');
});

test('stage agents must run in the foreground', () => {
  const agent = (tool_input) => res({ tool_name: 'Agent', tool_input, cwd: process.cwd() });
  assert.equal(agent({ subagent_type: 'baton:implementer', prompt: 'x', run_in_background: true }).decision, 'deny');
  assert.equal(agent({ subagent_type: 'baton:planner', prompt: 'x', isolation: 'worktree' }).decision, 'deny');
  assert.equal(agent({ subagent_type: 'baton:implementer', prompt: 'x', run_in_background: false }).decision, 'allow-by-silence');
  assert.equal(agent({ subagent_type: 'Explore', prompt: 'x', run_in_background: true }).decision, 'allow-by-silence');
});
