// Doc 06 §2 "Destructive commands": block force pushes, pushes to protected
// branches (stage/main), rm -rf and database drops, in every repo and for
// every agent including the main session. Pushing a feature/<id> branch stays allowed.
import path from 'node:path';
import { baseName } from '../lib/shell.mjs';
import { parseGit, currentBranch, upstreamBranch, shortRef } from '../lib/git.mjs';
import { deny, shellCommands, SHELL_TOOLS } from '../lib/io.mjs';

// git push options that take a separate value (so the value isn't read as a remote/refspec).
const PUSH_WITH_VALUE = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);

/** @returns {string|null} why this push is refused */
export function checkPush(args, dir, protectedBranches) {
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { positional.push(...args.slice(i + 1)); break; }
    if (a.startsWith('--')) {
      const name = a.split('=')[0];
      if (name === '--force' || name === '--force-with-lease' || name === '--force-if-includes') return `force push (${a}) is not allowed`;
      if (name === '--mirror' || name === '--all' || name === '--branches') return `${name} pushes every branch, including protected ones`;
      if (name === '--delete' || name === '--prune') return `${name} deletes remote branches; ask the person to do it`;
      if (PUSH_WITH_VALUE.has(name) && !a.includes('=')) i++;
      continue;
    }
    if (a.startsWith('-') && a.length > 1) {
      if (a.includes('f')) return `force push (${a}) is not allowed`;
      if (a.includes('d')) return `${a} deletes remote branches; ask the person to do it`;
      if (a === '-o') i++;
      continue;
    }
    positional.push(a);
  }

  const refspecs = positional.slice(1); // first positional is the remote
  const isProtected = (b) => b && protectedBranches.includes(shortRef(b));
  for (const spec of refspecs) {
    if (spec.startsWith('+')) return `force refspec ${spec} is not allowed`;
    const dst = spec.includes(':') ? spec.slice(spec.lastIndexOf(':') + 1) : spec;
    if (spec.startsWith(':')) return `${spec} deletes a remote branch; ask the person to do it`;
    const target = dst === 'HEAD' || dst === '@' ? currentBranch(dir) : dst;
    if (isProtected(target)) return `pushing to protected branch "${shortRef(target)}" is not allowed; push feature/<ticket> and open a PR`;
  }
  if (refspecs.length === 0) {
    // Bare `git push` / `git push origin`: git pushes the current branch, or
    // (push.default=upstream) to its upstream. Check both.
    const cur = currentBranch(dir);
    const up = upstreamBranch(dir);
    if (isProtected(cur)) return `the current branch "${cur}" is protected; push feature/<ticket> and open a PR`;
    if (isProtected(up)) return `this branch tracks protected "${up}"; push with an explicit refspec to feature/<ticket>`;
  }
  return null;
}

const RM = new Set(['rm']);
const PS_REMOVE = new Set(['remove-item', 'ri', 'del', 'erase', 'rd', 'rmdir']);

/** rm with recursive+force, PowerShell Remove-Item -Recurse -Force, cmd rd /s /q. */
export function checkRemove(argv) {
  const b = baseName(argv[0] ?? '');
  const flags = argv.slice(1).filter((a) => a.startsWith('-') || a.startsWith('/'));
  if (RM.has(b)) {
    const short = flags.filter((f) => /^-[^-]/.test(f)).join('');
    const recursive = /[rR]/.test(short) || flags.includes('--recursive');
    const force = /f/.test(short) || flags.includes('--force');
    // Git Bash on Windows: `rm -rf` and `rm -r -f` alike.
    if (recursive && force) return 'rm -rf is not allowed; delete specific files, or ask the person';
  }
  if (PS_REMOVE.has(b) || (b === 'rm' && flags.some((f) => /^-rec/i.test(f)))) {
    const lower = flags.map((f) => f.toLowerCase());
    const recursive = lower.some((f) => f.length >= 2 && '-recurse'.startsWith(f) && f !== '-') || lower.includes('/s');
    const force = lower.some((f) => (f.length >= 2 && '-force'.startsWith(f)) ) || lower.includes('/q');
    if (recursive && force) return `${argv[0]} with recurse+force is not allowed; delete specific files, or ask the person`;
  }
  return null;
}

const DB_DROP = [
  /\bdrop\s+(table|database|schema|collection)\b/i,
  /\btruncate\s+table\b/i,
  /(^|[\s;&|])dropdb(\s|$)/i,
  /\bprisma\s+(migrate\s+reset|db\s+push\s+[^\n]*--force-reset)\b/i,
  /\b(db:drop|db:reset|db:schema:load)\b/i,
  /\b(flushall|flushdb)\b/i,
  /\.drop(Database|Collection)\s*\(/,
];

export function checkDbDrop(rawCommand) {
  const hit = DB_DROP.find((re) => re.test(rawCommand));
  return hit ? `this looks like a database drop/reset (${rawCommand.match(hit)[0].trim()}); ask the person to run it` : null;
}

/** @param {object} input PreToolUse event  @param {object} ctx workspaceContext */
export default function destructive(input, ctx) {
  if (!SHELL_TOOLS.has(input.tool_name)) return null;
  const raw = String(input.tool_input?.command ?? '');
  const db = checkDbDrop(raw);
  if (db) return deny(db);
  for (const c of shellCommands(input)) {
    const rm = checkRemove(c.argv);
    if (rm) return deny(rm);
    const g = parseGit(c.argv, ctx.cwd);
    if (g?.sub === 'push') {
      const why = checkPush(g.args, path.resolve(g.dir), ctx.protectedBranches);
      if (why) return deny(why);
    }
  }
  return null;
}
