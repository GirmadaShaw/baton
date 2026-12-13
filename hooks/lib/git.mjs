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

// git commit options that take a value (so it isn't read as a pathspec).
const COMMIT_WITH_VALUE = new Set(['--author', '--date', '--cleanup', '--trailer', '--fixup', '--squash', '--pathspec-from-file', '-S', '--gpg-sign', '-t', '--template']);

/**
 * Reads the parts of `git commit` that Baton cares about.
 * @returns {{ message: string|null, file: string|null, all: boolean, amend: boolean, noVerify: boolean, reuse: boolean, pathspecs: string[] }}
 */
export function parseCommitArgs(args) {
  const msgs = [];
  const r = { message: null, file: null, all: false, amend: false, noVerify: false, reuse: false, pathspecs: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { r.pathspecs.push(...args.slice(i + 1)); break; }
    if (a.startsWith('--')) {
      const [name, inline] = [a.split('=')[0], a.includes('=') ? a.slice(a.indexOf('=') + 1) : null];
      if (name === '--message') msgs.push(inline ?? args[++i] ?? '');
      else if (name === '--file') r.file = inline ?? args[++i] ?? '';
      else if (name === '--all') r.all = true;
      else if (name === '--amend') r.amend = true;
      else if (name === '--no-verify') r.noVerify = true;
      else if (name === '--reuse-message' || name === '--reedit-message' || name === '--fixup' || name === '--squash') { r.reuse = true; if (inline == null) i++; }
      else if (COMMIT_WITH_VALUE.has(name) && inline == null) i++;
      continue;
    }
    if (a.startsWith('-') && a.length > 1) {
      // Short-option cluster such as -am "msg" or -m"msg".
      for (let j = 1; j < a.length; j++) {
        const c = a[j];
        if (c === 'a') r.all = true;
        else if (c === 'n') r.noVerify = true;
        else if (c === 'm' || c === 'F' || c === 'C' || c === 'c' || c === 't' || c === 'S') {
          const value = a.slice(j + 1) || args[++i] || '';
          if (c === 'm') msgs.push(value);
          else if (c === 'F') r.file = value;
          else if (c === 'C' || c === 'c') r.reuse = true;
          break;
        }
      }
      continue;
    }
    r.pathspecs.push(a);
  }
  if (msgs.length) r.message = msgs.join('\n\n');
  return r;
}

export function gitLines(dir, ...args) {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 })
      .split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

/** Repo root of dir (forward slashes), or null when dir isn't in a git repo. */
export const repoTop = (dir) => gitLines(dir, 'rev-parse', '--show-toplevel')[0] ?? null;

/** Files this commit would include (repo-relative): staged, plus tracked changes with -a, or the pathspecs. */
export function filesToCommit(dir, commit) {
  if (commit.pathspecs.length) return gitLines(dir, 'diff', '--name-only', 'HEAD', '--', ...commit.pathspecs);
  const staged = gitLines(dir, 'diff', '--cached', '--name-only');
  const tracked = commit.all ? gitLines(dir, 'diff', '--name-only') : [];
  return [...new Set([...staged, ...tracked])];
}
