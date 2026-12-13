// Finds the Baton workspace (the folder holding baton.config.json) and
// answers path questions in a way that works with Windows and POSIX paths.
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_PROTECTED = ['main', 'stage'];
const CONFIG = 'baton.config.json';

/** Walks up from dir to the folder that holds baton.config.json; null if none. */
export function findWorkspaceRoot(dir) {
  let d = path.resolve(dir || '.');
  for (;;) {
    if (fs.existsSync(path.join(d, CONFIG))) return d;
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}

export function loadConfig(root) {
  if (!root) return null;
  try { return JSON.parse(fs.readFileSync(path.join(root, CONFIG), 'utf8')); } catch { return null; }
}

/** Shared, lazily-loaded view of the workspace for one hook call. */
export function workspaceContext(cwd) {
  let root; let config;
  return {
    cwd,
    get root() { if (root === undefined) root = findWorkspaceRoot(cwd); return root; },
    get config() { if (config === undefined) config = loadConfig(this.root); return config; },
    get protectedBranches() {
      // Defaults always apply: a missing or edited config must not unprotect main/stage.
      return [...new Set([...DEFAULT_PROTECTED, ...(this.config?.protectedBranches ?? [])])];
    },
  };
}

/** Forward slashes, no trailing slash; lower-cased on Windows where paths are case-insensitive. */
export function normPath(p, cwd) {
  const abs = path.resolve(cwd || '.', String(p));
  const s = abs.replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? s.toLowerCase() : s;
}

/** Path of p relative to root with forward slashes, or null if p is outside root. */
export function relToRoot(p, root, cwd) {
  if (!root) return null;
  const a = normPath(p, cwd);
  const r = normPath(root);
  if (a === r) return '';
  return a.startsWith(r + '/') ? a.slice(r.length + 1) : null;
}

// tickets/<id>/ticket.md anywhere in a path (absolute or relative, either slash).
const TICKET_MD = /(^|[\\/])tickets[\\/][^\\/]+[\\/]ticket\.md$/i;
export const isTicketMd = (p) => TICKET_MD.test(String(p).trim());
const SPEC_MD = /(^|[\\/])tickets[\\/][^\\/]+[\\/]spec\.md$/i;
export const isSpecMd = (p) => SPEC_MD.test(String(p).trim());

// .env and .env.<anything>, except the committed example files people share on purpose.
const ENV_FILE = /(^|[\\/])\.env(\.[^\\/]+)?$/i;
const ENV_EXAMPLE = /\.env\.(example|sample|template|dist|defaults)$/i;
export const isSecretEnvFile = (p) => ENV_FILE.test(String(p).trim()) && !ENV_EXAMPLE.test(String(p).trim());
