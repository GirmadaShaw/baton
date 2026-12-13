#!/usr/bin/env node
// Prints the reviewer's scope for a ticket: per touched repo, the branch,
// the ticket's commits, the changed files (from git) and the repo's checks.
// Usage: node review-scope.mjs <ticket-id> [--cwd <dir>]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findWorkspaceRoot, loadConfig } from '../hooks/lib/workspace.mjs';
import { normalizeId, readSpec } from '../hooks/lib/ticket.mjs';
import { changedFiles, specReposInOrder } from '../hooks/lib/changes.mjs';
import { currentBranch } from '../hooks/lib/git.mjs';

export function reviewScope(cwd, rawId) {
  const root = findWorkspaceRoot(cwd);
  if (!root) return 'error: no Baton workspace here.';
  const id = normalizeId(rawId);
  const spec = readSpec(root, id);
  if (!spec) return `error: tickets/${id}/spec.md not found.`;
  const config = loadConfig(root) ?? {};
  const out = [`ticket: ${spec.fm.ticket ?? id}`, `base: ${config.baseBranch ?? 'main'}`];
  for (const c of changedFiles(root, config, specReposInOrder(spec, config))) {
    out.push('', `## ${c.repo}  (branch ${currentBranch(c.dir) ?? '?'})`);
    out.push(`checks: ${(config.repos?.[c.repo]?.checks ?? []).join(' ; ') || '(none configured)'}`);
    out.push(`commits (${c.commits.length}):`, ...c.commits.map((l) => `  ${l}`));
    out.push(`changed files (${c.committed.length}):`, ...c.committed.map((f) => `  ${f}`));
    if (c.uncommitted.length) out.push('uncommitted (report these; do not commit them):', ...c.uncommitted.map((f) => `  ${f}`));
  }
  return out.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const ci = args.indexOf('--cwd');
  const cwd = ci >= 0 ? args[ci + 1] : process.cwd();
  console.log(reviewScope(cwd, args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--cwd')[0]));
}
