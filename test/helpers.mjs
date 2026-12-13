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
