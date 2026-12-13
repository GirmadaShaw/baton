import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluate } from '../hooks/guards/index.mjs';
import { validateQa } from '../hooks/lib/qa.mjs';
import { onImplementerStop as onStop } from '../hooks/task-check.mjs';
import { status } from '../scripts/baton-status.mjs';
import { reviewScope } from '../scripts/review-scope.mjs';
import { builtFixture, git, bash, QA, SPEC } from './helpers.mjs';

const REV = 'baton:reviewer';
const asRev = (input) => ({ ...input, agent_type: REV, agent_id: 'r1' });
const res = (input) => evaluate(input) ?? { decision: 'allow-by-silence', reason: '' };
const writeAs = (root, file, content = 'x') => asRev({ tool_name: 'Write', tool_input: { file_path: file, content }, cwd: root });
const SPEC2 = SPEC('approved').replace('- AC-1: Export downloads a CSV', '- AC-1: Export downloads a CSV\n- AC-2: Columns match');

test('QA report rules', () => {
  const ctx = { specText: SPEC2, mergeOrder: ['backend'], infraTouched: false, fixShas: [] };
  assert.deepEqual(validateQa(QA(), ctx), []);
  const errs = (o, c = {}) => validateQa(QA(o), { ...ctx, ...c }).join('\n');
  assert.match(errs({ verdict: 'PASS' }), /verdict must be/);
  assert.match(errs({ order: 'frontend' }), /merge_order must be \[backend\]/);
  assert.match(errs({ rows: '| 1 | AC-1 x | s | e | Pass | t |' }), /AC-2 has no row/);
  assert.match(errs({ rows: '| 1 | AC-1 x | s | e | Pass | t |\n| 2 | AC-2 y | s | e | Maybe | t |' }), /Result must be Pass, Fail or Not tested/);
  assert.match(errs({ rows: '| 1 | AC-1 x | s | e | Fail | t |\n| 2 | AC-2 y | s | e | Pass | t |' }), /use NOT READY/);
  assert.equal(errs({ verdict: 'NOT READY', rows: '| 1 | AC-1 x | s | e | Fail | t |\n| 2 | AC-2 y | s | e | Not tested | needs DB |' }), '');
  assert.match(errs({ manual: '' }), /at least one item/);
  assert.match(errs({}, { infraTouched: true }), /infra change/);
  assert.match(errs({}, { fixShas: ['abc1234'] }), /abc1234 must be listed/);
  assert.match(errs({ footer: '' }), /QA PASS ≠ safe to merge/);
});

test('reviewer scope: only files the ticket changed, plus its own outputs', async () => {
  const { root, be, ticketDir, planFile } = await builtFixture();
  assert.equal(res(writeAs(root, path.join(be, 'src', 'a.mjs'))).decision, 'allow-by-silence');
  assert.match(res(writeAs(root, path.join(be, 'check.mjs'))).reason, /was not changed by this ticket/);
  assert.match(res(writeAs(root, path.join(be, 'src', 'new.mjs'))).reason, /was not changed by this ticket/);
  assert.match(res(writeAs(root, path.join(root, 'frontend', 'x.mjs'))).reason, /not in a touched repo/);
  assert.equal(res(writeAs(root, path.join(ticketDir, 'evidence', 'r.txt'))).decision, 'allow-by-silence');
  assert.equal(res(writeAs(root, path.join(ticketDir, 'qa-report.md'), QA())).decision, 'allow-by-silence');
  assert.match(res(writeAs(root, path.join(ticketDir, 'qa-report.md'), QA({ footer: '' }))).reason, /not complete yet/);
  const plan = fs.readFileSync(planFile, 'utf8');
  assert.equal(res(writeAs(root, planFile, plan + '\n## Review fixes\n- [x] R1 · backend · pending\n')).decision, 'allow-by-silence');
  assert.match(res(writeAs(root, planFile, plan.replace('src/b.mjs', 'src/**'))).reason, /tasks table/);
  assert.equal(res(asRev(bash('git -C backend push origin feature/t1', root))).decision, 'deny');
  assert.equal(res(asRev(bash('cd backend && node check.mjs', root))).decision, 'allow-by-silence');
});

test('reviewer fix commits: plan line, scope, size, message, checks, then ask', async () => {
  const { root, be, ticketDir, planFile } = await builtFixture();
  const msg = '-m "fix(review): trim csv" -m "Refs: T1\nTask: R1\nAcceptance: AC-1"';
  const commit = (m = msg) => res(asRev(bash(`git -C backend commit ${m}`, root)));
  fs.writeFileSync(path.join(be, 'src', 'a.mjs'), 'export const a = 2;\nexport const csv = (rows) => rows.join("\\n").trim();\n');
  git(be, 'add', 'src/a.mjs');

  assert.match(commit().reason, /Review fixes/);
  fs.appendFileSync(planFile, '\n## Review fixes\n- [x] R1 · backend · pending\n');
  assert.match(commit().reason, /commit\.md/);
  fs.mkdirSync(path.join(ticketDir, '.baton'), { recursive: true });
  fs.writeFileSync(path.join(ticketDir, '.baton', 'commit.md'), 'Trim CSV\n- trims trailing newline (AC-1)\n- careful: none\n- check passes\n');
  assert.match(commit('-m "fix: trim" -m "Refs: T1\nTask: R1"').reason, /fix\(review\)/);
  assert.match(commit('-m "fix(review): trim" -m "Refs: T1\nTask: R2"').reason, /Task: R1/);
  assert.match(commit('-m "fix(review): trim" -m "Refs: T1\nTask: R1\nAcceptance: AC-9"').reason, /not in the spec/);

  fs.writeFileSync(path.join(be, 'check.mjs'), fs.readFileSync(path.join(be, 'check.mjs'), 'utf8') + '// touched\n');
  git(be, 'add', 'check.mjs');
  assert.match(commit().reason, /already changed; not allowed: check\.mjs/);
  git(be, 'reset', '-q', 'check.mjs');
  git(be, 'checkout', '-q', '--', 'check.mjs');

  fs.writeFileSync(path.join(be, 'src', 'a.mjs'), Array.from({ length: 40 }, (_, i) => `export const x${i} = ${i};`).join('\n') + '\n');
  git(be, 'add', 'src/a.mjs');
  assert.match(commit().reason, /reviewer fixes are small/);
  fs.writeFileSync(path.join(be, 'src', 'a.mjs'), 'export const a = 2;\nexport const csv = (rows) => rows.join("\\n").trim();\n');
  git(be, 'add', 'src/a.mjs');

  fs.writeFileSync(path.join(be, 'FAIL'), '');
  assert.match(commit().reason, /checks fail with this fix/);
  fs.rmSync(path.join(be, 'FAIL'));

  const ok = commit();
  assert.equal(ok.decision, 'ask', ok.reason);
  assert.match(ok.reason, /^R1 · backend — reviewer fix: Trim CSV/);
  assert.match(ok.reason, /Checks passed \(run by Baton\): node check\.mjs/);
});

test('reviewer may finish only with fixes committed and a complete QA report', async () => {
  const { root, ticketDir, planFile } = await builtFixture();
  const stop = (id = 'r1') => onStop({ agent_type: REV, agent_id: id, cwd: root });
  assert.match(stop().block, /write tickets\/<id>\/qa-report\.md/);
  fs.writeFileSync(path.join(ticketDir, 'qa-report.md'), QA({ manual: '' }));
  assert.match(stop().block, /not complete/);
  fs.writeFileSync(path.join(ticketDir, 'qa-report.md'), QA());
  assert.equal(stop('r2'), null);
  fs.appendFileSync(planFile, '\n## Review fixes\n- [x] R1 · backend · pending\n');
  assert.match(stop('r3').block, /R1 is ticked/);
  fs.writeFileSync(planFile, fs.readFileSync(planFile, 'utf8').replace('R1 · backend · pending', 'R1 · backend · abc1234'));
  assert.match(stop('r4').block, /abc1234 must be listed/);
  fs.writeFileSync(path.join(ticketDir, 'qa-report.md'), QA({ fixes: '- backend src/a.mjs: trimmed (commit abc1234)' }));
  assert.equal(stop('r5'), null);
});

test('status reaches review, then done; review scope lists git changes', async () => {
  const { root, ticketDir } = await builtFixture();
  assert.equal(status(root, 't1').next, 'review');
  const scope = reviewScope(root, 't1');
  assert.match(scope, /## backend {2}\(branch feature\/t1\)/);
  assert.match(scope, /changed files \(2\):\n {2}src\/a\.mjs\n {2}src\/b\.mjs/);
  assert.match(scope, /checks: node check\.mjs/);
  fs.writeFileSync(path.join(ticketDir, 'qa-report.md'), QA());
  const s = status(root, 't1');
  assert.equal(s.next, 'done');
  assert.match(s.lines.join('\n'), /verdict READY FOR QA/);
});
