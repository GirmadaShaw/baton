// Doc 05 "How to collect changed files": per touched repo, everything
// committed on the ticket branch (git diff <base>...HEAD) plus anything
// uncommitted (git status). The reviewer's scope and its fix scope come
// from git, never from an agent's list.
import path from 'node:path';
import { gitLines } from './git.mjs';
import { repoPath } from './ticket.mjs';

/** Repos the approved spec lists, in the workspace's repo order. */
export function specReposInOrder(spec, config) {
  const specRepos = [].concat(spec?.fm?.repos ?? []).map((r) => String(r).toLowerCase());
  const order = (config?.repoOrder ?? []).map((r) => r.toLowerCase());
  return [...order.filter((r) => specRepos.includes(r)), ...specRepos.filter((r) => !order.includes(r))];
}

/** @returns {{ repo, dir, committed: string[], uncommitted: string[], commits: string[] }[]} */
export function changedFiles(root, config, repos) {
  const base = config?.baseBranch ?? 'main';
  return repos.map((repo) => {
    const dir = path.join(root, repoPath(config, repo));
    return {
      repo,
      dir,
      committed: gitLines(dir, 'diff', '--name-only', `${base}...HEAD`),
      uncommitted: gitLines(dir, 'status', '--porcelain').map((l) => l.slice(3).replace(/^.* -> /, '')),
      commits: gitLines(dir, 'log', '--format=%h %s', `${base}..HEAD`),
    };
  });
}
