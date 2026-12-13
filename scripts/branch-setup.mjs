#!/usr/bin/env node
// Doc 04 "Branch setup": once per ticket, in every repo the approved spec
// lists, create feature/<id> from an up-to-date main (or reuse it if it
// exists). Stops at the first problem and never forces anything.
// Usage: node branch-setup.mjs <ticket-id> [--cwd <dir>]
// Prints one line per repo; exits 1 with a "STOP:" line if anything is wrong.
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findWorkspaceRoot, loadConfig } from '../hooks/lib/workspace.mjs';
import { normalizeId, readSpec, gate, repoPath } from '../hooks/lib/ticket.mjs';

const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 }).trim();
const gitErr = (e) => String(e.stderr || e.message).trim().split(/\r?\n/).slice(-3).join(' ');

/** @returns {{ ok: boolean, lines: string[] }} */
export function setupBranches(cwd, rawId) {
  const lines = [];
  const stop = (msg) => ({ ok: false, lines: [...lines, `STOP: ${msg}`] });
  const root = findWorkspaceRoot(cwd);
  if (!root) return stop('no Baton workspace here.');
  const id = normalizeId(rawId);
  const g = gate(root, id);
  if (!g.open) return stop(`gate closed: ${g.reason}`);
  const config = loadConfig(root) ?? {};
  const base = config.baseBranch ?? 'main';
  const branch = `feature/${id}`;
  const specRepos = [].concat(readSpec(root, id).fm.repos ?? []).map((r) => String(r).toLowerCase());
  const order = config.repoOrder ?? specRepos;
  const repos = [...order.filter((r) => specRepos.includes(r)), ...specRepos.filter((r) => !order.includes(r))];

  for (const repo of repos) {
    const dir = path.join(root, repoPath(config, repo));
    let status;
    try { status = git(dir, 'status', '--porcelain'); } catch (e) { return stop(`${repo}: not a git repo at ${dir} (${gitErr(e)}).`); }
    if (status) {
      return stop(`${repo} has uncommitted changes. Commit or stash them yourself first, so authorship stays clean:\n${status.split('\n').slice(0, 10).join('\n')}`);
    }
    const exists = (() => { try { git(dir, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`); return true; } catch { return false; } })();
    try {
      if (exists) {
        if (git(dir, 'rev-parse', '--abbrev-ref', 'HEAD') !== branch) git(dir, 'checkout', '-q', branch);
        lines.push(`${repo}: resumed existing ${branch}`);
        continue;
      }
      git(dir, 'checkout', '-q', base);
      git(dir, 'pull', '-q', '--ff-only', 'origin', base);
      git(dir, 'checkout', '-q', '-b', branch);
      lines.push(`${repo}: created ${branch} from an up-to-date ${base} (${git(dir, 'rev-parse', '--short', 'HEAD')})`);
    } catch (e) {
      return stop(`${repo}: ${gitErr(e)}. Nothing was forced; fix this and run /baton:run ${id} again.`);
    }
  }
  return { ok: true, lines };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const ci = args.indexOf('--cwd');
  const cwd = ci >= 0 ? args[ci + 1] : process.cwd();
  const id = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--cwd')[0];
  const r = setupBranches(cwd, id);
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
