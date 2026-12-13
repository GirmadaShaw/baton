import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePlan, parseAcs, validatePlan, specAcs } from '../hooks/lib/plan.mjs';

export const APPROVED_SPEC = `---
ticket: SDPL-182
size: M
repos: [backend, frontend]
status: approved
spec_hash: sha256:abc
---
# SDPL-182
## Acceptance criteria
- AC-1: export downloads filtered rows
- AC-2: columns match
- AC-3: over 50k refused
`;

export const PLAN = (o = {}) => `---
ticket: SDPL-182
spec_hash: ${o.hash ?? 'sha256:abc'}
status: ${o.status ?? 'ready'}
---

# Plan · SDPL-182

## Order
T1 (backend) → T2 (backend) → T3 (frontend)

## Tasks
| ID | Repo | Title | ACs | Files | Depends on | Check |
|---|---|---|---|---|---|---|
${o.rows ?? `| T1 | backend | Export contract | AC-1, AC-3 | \`src/api/orders.ts\`, src/types/order.ts | — | npm test |
| T2 | backend | CSV endpoint | AC-1..3 | src/api/export/**, tests/api/export.test.ts | T1 | npm test -- export |
| T3 | frontend | Export button | AC-1, AC-3 | src/orders/OrdersToolbar.tsx | T2 | npm run lint; screenshot |`}

## Progress
${o.progress ?? '- [x] T1 · backend · a1b2c3d · 2026-12-14 10:42\n- [ ] T2\n- [ ] T3'}

## Decisions & surprises
- none
`;

test('parses tasks, ACs, files, deps and progress', () => {
  const { fm, tasks, progress } = parsePlan(PLAN());
  assert.equal(fm.status, 'ready');
  assert.equal(tasks.length, 3);
  assert.deepEqual(tasks[0], { id: 'T1', repo: 'backend', title: 'Export contract', acs: [1, 3], blocker: false, files: ['src/api/orders.ts', 'src/types/order.ts'], depends: [], check: 'npm test' });
  assert.deepEqual(tasks[1].acs, [1, 2, 3]);
  assert.deepEqual(tasks[2].depends, ['T2']);
  assert.deepEqual(progress.map((p) => [p.id, p.done]), [['T1', true], ['T2', false], ['T3', false]]);
});

test('parseAcs handles lists, ranges and blockers', () => {
  assert.deepEqual(parseAcs('AC-1..3'), { acs: [1, 2, 3], blocker: false });
  assert.deepEqual(parseAcs('AC-2 – AC-4'), { acs: [2, 3, 4], blocker: false });
  assert.deepEqual(parseAcs('blocker'), { acs: [], blocker: true });
  assert.deepEqual(specAcs(APPROVED_SPEC), [1, 2, 3]);
});

test('a good plan validates', () => {
  const r = validatePlan(PLAN(), APPROVED_SPEC, { repoOrder: ['infra', 'backend', 'frontend'] });
  assert.deepEqual(r, { errors: [], warnings: [] });
});

test('catches the doc 03 rule breaks', () => {
  const errs = (o) => validatePlan(PLAN(o), APPROVED_SPEC, { repoOrder: ['infra', 'backend', 'frontend'] }).errors.join('\n');
  assert.match(errs({ hash: 'sha256:old' }), /spec_hash/);
  assert.match(errs({ status: 'whatever' }), /status must be/);
  assert.match(errs({ rows: '| T1 | infra | x | AC-1..3 | a.json | — | npm test |' }), /repo "infra" is not in the approved spec/);
  assert.match(errs({ rows: '| T1 | backend | x | | a.js | — | npm test |' }), /at least one AC/);
  assert.match(errs({ rows: '| T1 | backend | x | AC-9 | a.js | — | npm test |' }), /AC-9 is not in the spec/);
  assert.match(errs({ rows: '| T1 | backend | x | AC-1 | a.js | — | npm test |' }), /AC-2 is not covered/);
  assert.match(errs({ rows: '| T1 | backend | x | AC-1..3 | ** | — | npm test |' }), /not a scope/);
  assert.match(errs({ rows: '| T1 | backend | x | AC-1..3 | ../other/x.js | — | npm test |' }), /relative to the repo/);
  assert.match(errs({ rows: '| T1 | backend | x | AC-1..3 | a.js | — | |' }), /give the check/);
  assert.match(errs({ rows: '| T1 | backend | x | AC-1..3 | a.js | T2 | npm test |\n| T2 | backend | y | blocker | b.js | — | npm test |' }), /depends on T2, which must come earlier/);
  assert.match(errs({ rows: '| T2 | backend | x | AC-1..3 | a.js | — | npm test |' }), /numbered in order/);
  assert.match(errs({ progress: '- [ ] T1' }), /- \[ \] T2/);
  assert.match(errs({ rows: '' }), /no tasks found/);
});

test('warns on repo order and size, and a blocked plan skips task checks', () => {
  const rows = '| T1 | frontend | a | AC-1..3 | a.js | — | npm test |\n| T2 | backend | b | AC-1 | b.js | T1 | npm test |\n| T3 | backend | c | AC-1 | c.js | — | npm test |';
  const r = validatePlan(PLAN({ rows }), APPROVED_SPEC.replace('size: M', 'size: S'), { repoOrder: ['infra', 'backend', 'frontend'] });
  assert.deepEqual(r.errors, []);
  assert.match(r.warnings.join('\n'), /T2 \(backend\) comes after T1 \(frontend\)/);
  assert.match(r.warnings.join('\n'), /3 tasks for a size S ticket/);
  assert.deepEqual(validatePlan(PLAN({ status: 'blocked', rows: '' }), APPROVED_SPEC).errors, []);
});
