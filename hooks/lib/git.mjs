// Recognises git calls in parsed shell commands and runs small read-only git
// queries for guards (current branch, upstream).
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { baseName } from './shell.mjs';

// Global options (before the subcommand) that take a separate value.
const GLOBAL_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--exec-path', '--list-cmds', '--attr-source']);

/**
 * @param {string[]} argv one simple command
 * @param {string} cwd the directory the command runs in
 * @returns {null | { sub: string, args: string[], dir: string, configs: string[] }}
 *   dir is where git acts: cwd plus every -C, in order (git applies them cumulatively).
 */
export function parseGit(argv, cwd) {
  if (!argv.length || baseName(argv[0]) !== 'git') return null;
  let dir = cwd;
  const configs = [];
  let i = 1;
  for (; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('-')) break;
    const eq = a.indexOf('=');
    const name = eq > 0 ? a.slice(0, eq) : a;
    if (GLOBAL_WITH_VALUE.has(name)) {
      const value = eq > 0 ? a.slice(eq + 1) : argv[++i];
      if (name === '-C' && value != null) dir = path.resolve(dir, value);
      if (name === '-c' && value != null) configs.push(value);
      if (name === '--work-tree' && value != null) dir = path.resolve(dir, value);
    }
  }
  if (i >= argv.length) return { sub: '', args: [], dir, configs };
  return { sub: argv[i].toLowerCase(), args: argv.slice(i + 1), dir, configs };
}

function gitQuery(dir, ...args) {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
  } catch {
    return null;
  }
}

export const currentBranch = (dir) => gitQuery(dir, 'rev-parse', '--abbrev-ref', 'HEAD');

/** Upstream branch name without the remote, e.g. "main" for origin/main; null if none. */
export function upstreamBranch(dir) {
  const u = gitQuery(dir, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}');
  return u ? u.replace(/^[^/]+\//, '') : null;
}

/** "refs/heads/main" → "main"; leaves other names alone. */
export const shortRef = (ref) => String(ref).replace(/^refs\/heads\//, '');
