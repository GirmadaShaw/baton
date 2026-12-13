// Doc 01: `tickets/<id>/ticket.md` is the original record and agents never edit it.
// Doc 06 §2: agents never read secrets (.env, .env.*).
// Applies to every agent including the main session. Shell commands are
// checked too, because a permission rule on Write/Read does not stop `echo > file`.
import { baseName } from '../lib/shell.mjs';
import { isTicketMd, isSecretEnvFile } from '../lib/workspace.mjs';
import { deny, shellCommands, toolPaths, WRITE_TOOLS, SHELL_TOOLS } from '../lib/io.mjs';

// Programs that change or remove the files named in their arguments.
const WRITERS = new Set([
  'rm', 'mv', 'tee', 'truncate', 'touch', 'dd', 'ln', 'install', 'shred', 'unlink', 'patch',
  'set-content', 'add-content', 'out-file', 'clear-content', 'remove-item', 'move-item', 'rename-item', 'new-item',
  'sc', 'ac', 'ri', 'mi', 'rni', 'ni', 'del', 'erase', 'move', 'ren', 'rename',
]);
const COPIERS = new Set(['cp', 'copy', 'copy-item', 'cpi', 'robocopy', 'xcopy']); // only the destination counts
const IN_PLACE = new Set(['sed', 'perl', 'ruby']); // write only with -i
const SCRIPTERS = new Set(['node', 'python', 'python3', 'py', 'deno', 'bun', 'ruby', 'perl', 'php']);
const GIT_WRITERS = new Set(['rm', 'mv', 'checkout', 'restore', 'reset', 'apply', 'stash']);
const SCRIPT_WRITE = /writeFile|appendFile|createWriteStream|rmSync|unlink|rename|copyFile|truncate|open\([^)]*['"][wa+]|\.write\(|write_text|Path\([^)]*\)\.(unlink|rename|write)/;

/** @returns {string|null} why the shell command writes to ticket.md */
export function shellWritesTicket(cmd) {
  if (cmd.redirects.some((r) => r.op.includes('>') && isTicketMd(r.target))) return 'redirects output into ticket.md';
  const [prog, ...args] = cmd.argv;
  if (!prog) return null;
  const b = baseName(prog);
  const hits = args.filter(isTicketMd);
  if (WRITERS.has(b) && hits.length) return `${prog} would change ticket.md`;
  if (COPIERS.has(b)) {
    const dest = args.filter((a) => !a.startsWith('-')).at(-1);
    if (dest && isTicketMd(dest)) return `${prog} would overwrite ticket.md`;
  }
  if (IN_PLACE.has(b) && hits.length && args.some((a) => /^-[a-zA-Z]*i/.test(a) || a === '--in-place')) return `${prog} -i would edit ticket.md`;
  if (b === 'git' && hits.length && args.some((a) => GIT_WRITERS.has(a))) return 'git would change ticket.md';
  if (SCRIPTERS.has(b) && /ticket\.md/i.test(cmd.raw) && SCRIPT_WRITE.test(cmd.raw)) return `${prog} script would write ticket.md`;
  return null;
}

// Programs that print or copy file contents.
const READERS = new Set([
  'cat', 'type', 'less', 'more', 'head', 'tail', 'grep', 'rg', 'egrep', 'awk', 'sed', 'cut', 'sort', 'strings', 'xxd', 'od', 'base64',
  'source', '.', 'cp', 'mv', 'scp', 'curl', 'nl', 'bat', 'diff', 'get-content', 'gc', 'select-string', 'sls', 'copy-item', 'import-csv',
]);

/** @returns {string|null} why the shell command reads a secrets file */
export function shellReadsSecret(cmd) {
  if (cmd.redirects.some((r) => r.op === '<' && isSecretEnvFile(r.target))) return 'reads a .env file';
  const [prog, ...args] = cmd.argv;
  if (!prog) return null;
  const b = baseName(prog);
  const named = args.map((a) => a.replace(/^-[-\w]*=/, '')).filter(isSecretEnvFile);
  if (named.length && (READERS.has(b) || SCRIPTERS.has(b) || b === 'git')) return `${prog} would read ${named[0]}`;
  if (SCRIPTERS.has(b) && /(^|[\\/'"\s])\.env(\.(?!example|sample|template)[\w-]+)?['"\s)]/.test(cmd.raw)) return `${prog} script would read a .env file`;
  return null;
}

export default function protectedFiles(input) {
  const tool = input.tool_name;
  if (WRITE_TOOLS.has(tool) && toolPaths(input).some(isTicketMd)) {
    return deny('tickets/<id>/ticket.md is the original pasted ticket and is never edited by agents. Put refinements in spec.md.');
  }
  if ((tool === 'Read' || tool === 'Grep' || WRITE_TOOLS.has(tool)) && toolPaths(input).some(isSecretEnvFile)) {
    return deny('.env files hold secrets and are off limits to agents. Use .env.example or ask the person.');
  }
  if (SHELL_TOOLS.has(tool)) {
    for (const c of shellCommands(input)) {
      const w = shellWritesTicket(c);
      if (w) return deny(`${w}. ticket.md is the original pasted ticket and is never edited by agents.`);
      const r = shellReadsSecret(c);
      if (r) return deny(`${r}. .env files hold secrets and are off limits to agents.`);
    }
  }
  return null;
}
