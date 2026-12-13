import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export function tmpDir(prefix = 'baton-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/**
 * A repo with an origin remote, branches main + stage + feature/x on the remote,
 * checked out at `branch`. Returns the repo path.
 */
export function repoWithRemote(branch = 'main', { upstream } = {}) {
  const root = tmpDir();
  const bare = path.join(root, 'origin.git');
  const repo = path.join(root, 'repo');
  git(root, 'init', '-q', '--bare', '-b', 'main', bare);
  git(root, 'clone', '-q', bare, repo);
  git(repo, 'checkout', '-q', '-b', 'main');
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init');
  git(repo, 'push', '-q', 'origin', 'main', 'main:stage', 'main:feature/x');
  if (branch !== 'main') git(repo, 'checkout', '-q', '-b', branch);
  if (upstream) git(repo, 'branch', '-q', '--set-upstream-to', `origin/${upstream}`);
  return repo;
}

export const bash = (command, cwd = process.cwd()) => ({ tool_name: 'Bash', tool_input: { command }, cwd });
export const ps = (command, cwd = process.cwd()) => ({ tool_name: 'PowerShell', tool_input: { command }, cwd });
export const fileTool = (tool_name, file_path, cwd = process.cwd()) => ({ tool_name, tool_input: { file_path }, cwd });

/** A minimal Baton workspace: git repo, baton.config.json, tickets/<id>/ticket.md. */
export function workspace(id = 't1') {
  const root = tmpDir('baton-ws-');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'Ada Lovelace');
  git(root, 'config', 'user.email', 'ada@example.com');
  fs.writeFileSync(path.join(root, 'baton.config.json'), JSON.stringify({ repoOrder: ['backend'], repos: { backend: { path: 'backend', checks: ['npm test'] } } }));
  fs.mkdirSync(path.join(root, 'tickets', id), { recursive: true });
  fs.writeFileSync(path.join(root, 'tickets', id, 'ticket.md'), 'Export orders as CSV please\n');
  return root;
}

export const SPEC = (status = 'awaiting-approval', extra = '') => `---
ticket: T1
type: feature                 # feature | bug | chore
size: S
repos: [backend]
status: ${status}
approved_by:                  # written by the approval hook only
approved_at:
spec_hash:
---

# T1 · Export orders
${extra}
## Acceptance criteria
- AC-1: Export downloads a CSV
`;

export function writeSpec(root, id, text) {
  const p = path.join(root, 'tickets', id, 'spec.md');
  fs.writeFileSync(p, text);
  return p;
}

/**
 * An approved ticket ready to build: workspace with a `backend` repo (origin
 * remote, main), approved spec t1 (AC-1, AC-2), plan with T1 (src/a.mjs,
 * test/**) and T2 (src/b.mjs). The repo's check is `node check.mjs`, which
 * fails when the file FAIL exists in the repo.
 */
export async function buildFixture() {
  const { handlePrompt } = await import('../hooks/approval.mjs');
  const { parse } = await import('../hooks/lib/frontmatter.mjs');
  const root = workspace();
  fs.writeFileSync(path.join(root, 'baton.config.json'), JSON.stringify({
    baseBranch: 'main', protectedBranches: ['main', 'stage'], repoOrder: ['backend'],
    repos: { backend: { path: 'backend', checks: ['node check.mjs'] } },
  }));
  fs.writeFileSync(path.join(root, '.gitignore'), 'backend/\n.baton/\ntickets/*/.baton/\n');
  const bare = path.join(root, '..', `${path.basename(root)}-origin.git`);
  git(root, 'init', '-q', '--bare', '-b', 'main', bare);
  const be = path.join(root, 'backend');
  git(root, 'clone', '-q', bare, be);
  git(be, 'checkout', '-q', '-b', 'main');
  git(be, 'config', 'user.name', 'Ada Lovelace');
  git(be, 'config', 'user.email', 'ada@example.com');
  fs.mkdirSync(path.join(be, 'src'));
  fs.writeFileSync(path.join(be, 'src', 'a.mjs'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(be, 'check.mjs'), "import fs from 'node:fs'; if (fs.existsSync('FAIL')) { console.error('check failed: FAIL present'); process.exit(1); }\n");
  git(be, 'add', '-A');
  git(be, 'commit', '-q', '-m', 'init');
  git(be, 'push', '-q', 'origin', 'main', 'main:stage');

  const spec = SPEC().replace('- AC-1: Export downloads a CSV', '- AC-1: Export downloads a CSV\n- AC-2: Columns match');
  writeSpec(root, 't1', spec);
  handlePrompt({ prompt: '/baton:run t1', cwd: root });
  handlePrompt({ prompt: 'Approve & build', cwd: root });
  const hash = parse(fs.readFileSync(path.join(root, 'tickets', 't1', 'spec.md'), 'utf8')).spec_hash;
  const planFile = path.join(root, 'tickets', 't1', 'plan.md');
  fs.writeFileSync(planFile, `---
ticket: T1
spec_hash: ${hash}
status: ready
---
# Plan · T1
## Tasks
| ID | Repo | Title | ACs | Files | Depends on | Check |
|---|---|---|---|---|---|---|
| T1 | backend | Export | AC-1 | src/a.mjs, test/** | — | node check.mjs |
| T2 | backend | Columns | AC-2 | src/b.mjs | T1 | node check.mjs |
## Progress
- [ ] T1
- [ ] T2
## Decisions & surprises
`);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'ticket t1');
  return { root, be, planFile, ticketDir: path.join(root, 'tickets', 't1') };
}

export const MSG = '-m "feat(api): export orders" -m "Refs: T1\nTask: T1/2\nAcceptance: AC-1"';

/** buildFixture() after the implementer: T1 and T2 committed on feature/t1, plan done. */
export async function builtFixture() {
  const f = await buildFixture();
  const { setupBranches } = await import('../scripts/branch-setup.mjs');
  setupBranches(f.root, 't1');
  fs.writeFileSync(path.join(f.be, 'src', 'a.mjs'), 'export const a = 2;\nexport const csv = (rows) => rows.join("\\n");\n');
  git(f.be, 'add', 'src/a.mjs');
  git(f.be, 'commit', '-q', '-m', 'feat(api): export');
  const s1 = git(f.be, 'rev-parse', '--short', 'HEAD');
  fs.writeFileSync(path.join(f.be, 'src', 'b.mjs'), 'export const columns = ["id"];\n');
  git(f.be, 'add', 'src/b.mjs');
  git(f.be, 'commit', '-q', '-m', 'feat(api): columns');
  const s2 = git(f.be, 'rev-parse', '--short', 'HEAD');
  fs.writeFileSync(f.planFile, fs.readFileSync(f.planFile, 'utf8')
    .replace('- [ ] T1', `- [x] T1 · backend · ${s1} · 2026-12-14`)
    .replace('- [ ] T2', `- [x] T2 · backend · ${s2} · 2026-12-14`)
    .replace('status: ready', 'status: done'));
  git(f.root, 'add', '-A');
  git(f.root, 'commit', '-q', '-m', 'progress');
  return f;
}

export const QA = (o = {}) => `---
ticket: T1
merge_order: [${o.order ?? 'backend'}]
date: 2026-12-14
verdict: ${o.verdict ?? 'READY FOR QA'}
---

# QA · T1 · Export orders

## Tested
| # | What | Steps | Expected | Result | Evidence |
|---|---|---|---|---|---|
${o.rows ?? `| 1 | AC-1 Export downloads a CSV | Orders → Export | CSV file | Pass | node check.mjs passed |
| 2 | AC-2 Columns match | Open CSV | Same columns | Pass | src/b.mjs:1 |`}

## Please check manually
${o.manual ?? '- Download in a real browser.'}

## Reviewer fixes
${o.fixes ?? 'None.'}

${o.footer ?? 'QA PASS ≠ safe to merge — the human PR review is still required.'}
`;
