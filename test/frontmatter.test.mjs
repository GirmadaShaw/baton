import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, setFields, bodyHash, split } from '../hooks/lib/frontmatter.mjs';

const SPEC = `---
ticket: SDPL-182
type: feature                 # feature | bug | chore
repos: [backend, frontend]    # infra untouched
status: awaiting-approval
approved_by:                  # written by the approval hook only
---

# SDPL-182 · Export

- AC-1: thing
`;

test('parses scalars, arrays and strips comments', () => {
  assert.deepEqual(parse(SPEC), { ticket: 'SDPL-182', type: 'feature', repos: ['backend', 'frontend'], status: 'awaiting-approval', approved_by: '' });
  assert.deepEqual(parse('no frontmatter'), {});
});

test('setFields updates in place, keeps comments, appends missing keys', () => {
  const out = setFields(SPEC, { status: 'approved', approved_by: 'Ada <ada@x.io>', spec_hash: 'sha256:abc' });
  const fm = parse(out);
  assert.equal(fm.status, 'approved');
  assert.equal(fm.approved_by, 'Ada <ada@x.io>');
  assert.equal(fm.spec_hash, 'sha256:abc');
  assert.match(out, /approved_by: Ada <ada@x\.io>\s+# written by the approval hook only/);
  assert.match(out, /type: feature\s+# feature \| bug \| chore/);
  assert.equal(split(out).body, split(SPEC).body);
});

test('setFields quotes values YAML would misread', () => {
  const out = setFields(SPEC, { approved_at: '2026-12-14T10:42:00Z' });
  assert.equal(parse(out).approved_at, '2026-12-14T10:42:00Z');
});

test('bodyHash ignores frontmatter, line endings and trailing spaces, not wording', () => {
  const h = bodyHash(SPEC);
  assert.equal(bodyHash(setFields(SPEC, { status: 'approved' })), h);
  assert.equal(bodyHash(SPEC.replace(/\n/g, '\r\n')), h);
  assert.equal(bodyHash(SPEC.replace('thing', 'thing   ')), h);
  assert.notEqual(bodyHash(SPEC.replace('thing', 'other thing')), h);
});
