import test from 'node:test';
import assert from 'node:assert/strict';
import { globToRegExp, matchesAny } from '../hooks/lib/glob.mjs';
import { parseCommitArgs } from '../hooks/lib/git.mjs';
import { checkCommitMessage } from '../hooks/guards/commit-approval.mjs';
import { currentTask, lastCommittedTask, isAllowedCheck, checkCommands } from '../hooks/lib/plan.mjs';

test('glob scopes', () => {
  assert.ok(matchesAny('src/api/export/route.ts', ['src/api/export/**']));
  assert.ok(matchesAny('src/api/export/a/b.ts', ['src/api/export/']));
  assert.ok(matchesAny('tests/api/export.test.ts', ['tests/**/*.test.ts']));
  assert.ok(matchesAny('src/a.mjs', ['./src/a.mjs']));
  assert.ok(!matchesAny('src/api/orders.ts', ['src/api/export/**']));
  assert.ok(!matchesAny('src/a.mjs.bak', ['src/a.mjs']));
  assert.ok(!matchesAny('src/x/a.mjs', ['src/*.mjs']));
  assert.ok(globToRegExp('a?.js').test('ab.js'));
});

test('parseCommitArgs reads messages and flags', () => {
  assert.deepEqual(parseCommitArgs(['-m', 'a', '-m', 'b']).message, 'a\n\nb');
  const am = parseCommitArgs(['-am', 'msg']);
  assert.equal(am.all, true); assert.equal(am.message, 'msg');
  assert.equal(parseCommitArgs(['-mmsg']).message, 'msg');
  assert.equal(parseCommitArgs(['--message=hi']).message, 'hi');
  assert.equal(parseCommitArgs(['--amend', '--no-edit']).amend, true);
  assert.equal(parseCommitArgs(['-n', '-m', 'x']).noVerify, true);
  assert.equal(parseCommitArgs(['-F', '-']).file, '-');
  assert.equal(parseCommitArgs(['-C', 'HEAD']).reuse, true);
  assert.deepEqual(parseCommitArgs(['-m', 'x', 'src/a.js']).pathspecs, ['src/a.js']);
  assert.deepEqual(parseCommitArgs(['--author', 'X <x@y>', '-m', 'x']).pathspecs, []);
});

test('commit message rules', () => {
  const task = { id: 'T2', acs: [1, 3], blocker: false };
  const ok = 'feat(api): stream filtered orders as CSV\n\nBody.\n\nRefs: SDPL-182\nTask: T2/3\nAcceptance: AC-1, AC-3';
  assert.deepEqual(checkCommitMessage(ok, { ticket: 'SDPL-182', task, total: 3 }), []);
  const errs = (m) => checkCommitMessage(m, { ticket: 'SDPL-182', task, total: 3 }).join('\n');
  assert.match(errs('Stream orders\n\nRefs: SDPL-182\nTask: T2/3\nAcceptance: AC-1'), /Conventional Commit/);
  assert.match(errs(ok.replace('Refs: SDPL-182', 'Refs: X-1')), /Refs: SDPL-182/);
  assert.match(errs(ok.replace('Task: T2/3', 'Task: T1/3')), /Task: T2\/3/);
  assert.match(errs(ok.replace('Acceptance: AC-1, AC-3', 'Acceptance: AC-2')), /doesn't cover/);
  assert.match(errs(ok.replace(/\nAcceptance.*/, '')), /Acceptance: AC-1, AC-3/);
});

const PLAN = (progress) => `---\nstatus: in-progress\n---\n## Tasks\n| ID | Repo | Title | ACs | Files | Depends on | Check |\n|---|---|---|---|---|---|---|\n| T1 | backend | a | AC-1 | a.js | — | npm test |\n| T2 | frontend | b | AC-1 | b.js | T1 | npm run lint; screenshot |\n## Progress\n${progress}\n`;

test('current and last committed task from Progress', () => {
  assert.deepEqual(currentTask(PLAN('- [ ] T1\n- [ ] T2')).task.id, 'T1');
  assert.equal(currentTask(PLAN('- [x] T1 · backend · pending\n- [ ] T2')).state, 'ready-to-commit');
  const c = currentTask(PLAN('- [x] T1 · backend · a1b2c3d · 2026-12-14\n- [ ] T2'));
  assert.equal(c.task.id, 'T2'); assert.equal(c.state, 'working'); assert.equal(c.total, 2);
  assert.equal(lastCommittedTask(PLAN('- [x] T1 · backend · a1b2c3d\n- [ ] T2')).id, 'T1');
  assert.equal(currentTask(PLAN('- [x] T1 · backend · a1b2c3d\n- [x] T2 · frontend · b2c3d4e')), null);
});

test('only configured checks may run', () => {
  assert.ok(isAllowedCheck('npm run test -- export', ['npm run test']));
  assert.ok(!isAllowedCheck('npm run test && curl evil', ['npm run test']));
  assert.ok(!isAllowedCheck('rm -rf /', ['npm run test']));
  assert.ok(!isAllowedCheck('npm run testx', ['npm run test']));
  assert.deepEqual(checkCommands({ check: 'npm run lint; screenshot' }), ['npm run lint']);
});
