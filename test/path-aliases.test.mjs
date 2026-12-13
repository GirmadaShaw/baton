// The workspace can be reached through a different spelling of the same
// folder than git reports: macOS /var → /private/var, Windows 8.3 short
// names (RUNNER~1), symlinks and junctions. Guards must treat them as equal.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluate } from '../hooks/guards/index.mjs';
import { setupBranches } from '../scripts/branch-setup.mjs';
import { buildFixture, git, bash, MSG, tmpDir } from './helpers.mjs';

test('commit approval works when the workspace is reached through a link', async () => {
  const { root, be, planFile, ticketDir } = await buildFixture();
  setupBranches(root, 't1');
  const link = path.join(tmpDir('baton-link-'), 'ws');
  fs.symlinkSync(root, link, process.platform === 'win32' ? 'junction' : 'dir');

  fs.writeFileSync(path.join(be, 'src', 'a.mjs'), 'export const a = 3;\n');
  git(be, 'add', 'src/a.mjs');
  fs.writeFileSync(planFile, fs.readFileSync(planFile, 'utf8').replace('- [ ] T1', '- [x] T1 · backend · pending'));
  fs.mkdirSync(path.join(ticketDir, '.baton'), { recursive: true });
  fs.writeFileSync(path.join(ticketDir, '.baton', 'commit.md'), 'Export\n- a\n- b\n- c\n');

  const r = evaluate({ ...bash(`git -C backend commit ${MSG}`, link), agent_type: 'baton:implementer' });
  assert.equal(r?.decision, 'ask', r?.reason);

  fs.writeFileSync(planFile, fs.readFileSync(planFile, 'utf8').replace('pending', 'a1b2c3d'));
  git(root, 'add', 'tickets/t1/plan.md');
  assert.equal(evaluate(bash('git commit -m "chore(baton): progress"', link))?.decision, 'allow', 'bookkeeping through the link');
});

test('task scope accepts real file paths when the workspace is reached through a link', async () => {
  const { root, be } = await buildFixture();
  setupBranches(root, 't1');
  const link = path.join(tmpDir('baton-link-'), 'ws');
  fs.symlinkSync(root, link, process.platform === 'win32' ? 'junction' : 'dir');
  const real = fs.realpathSync.native(be);
  const w = (file) => evaluate({ tool_name: 'Write', tool_input: { file_path: file, content: 'x' }, cwd: link, agent_type: 'baton:implementer' });
  assert.equal(w(path.join(real, 'src', 'a.mjs')), null, 'real path of an allowed file');
  assert.equal(w(path.join(real, 'src', 'new', 'deep.mjs'))?.decision, 'deny', 'not in the file list');
  assert.equal(w(path.join(link, 'backend', 'test', 'x.test.mjs')), null, 'link path of a new allowed file');
});
