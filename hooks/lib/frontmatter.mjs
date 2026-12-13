// Minimal YAML-frontmatter support for spec.md / plan.md / qa-report.md.
// Only the subset Baton writes: `key: value`, `key: [a, b]`, `# comments`.
// Updates are made line by line so the rest of the file (and comments) stay as they are.
import { createHash } from 'node:crypto';

const FM = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** @returns {{ frontmatter: string | null, body: string }} */
export function split(text) {
  const m = FM.exec(text);
  if (!m) return { frontmatter: null, body: text };
  return { frontmatter: m[1], body: text.slice(m[0].length) };
}

function stripComment(v) {
  let q = null;
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '#' && (i === 0 || /\s/.test(v[i - 1]))) return v.slice(0, i).trimEnd();
  }
  return v.trimEnd();
}

const unquote = (s) => (/^(["']).*\1$/.test(s) ? s.slice(1, -1) : s);

function parseValue(raw) {
  const v = stripComment(raw).trim();
  if (v.startsWith('[') && v.endsWith(']')) {
    return v.slice(1, -1).split(',').map((x) => unquote(x.trim())).filter((x) => x !== '');
  }
  return unquote(v);
}

/** Parses the frontmatter of a whole document into a flat object; {} if none. */
export function parse(text) {
  const { frontmatter } = split(text);
  const out = {};
  if (frontmatter == null) return out;
  for (const line of frontmatter.split(/\r?\n/)) {
    const m = /^([A-Za-z_][\w-]*)\s*:(.*)$/.exec(line);
    if (m) out[m[1]] = parseValue(m[2]);
  }
  return out;
}

function formatValue(v) {
  if (Array.isArray(v)) return `[${v.join(', ')}]`;
  if (v == null) return '';
  const s = String(v);
  // Quote values that YAML would misread (colons, leading #, etc.).
  return /[:#\[\]{},]|^\s|\s$/.test(s) ? JSON.stringify(s) : s;
}

/**
 * Sets fields in the frontmatter, keeping any trailing `# comment` on the line
 * and appending keys that are missing. Creates a frontmatter block if there is none.
 */
export function setFields(text, fields) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const { frontmatter, body } = split(text);
  const lines = frontmatter == null ? [] : frontmatter.split(/\r?\n/);
  const todo = new Map(Object.entries(fields));
  const updated = lines.map((line) => {
    const m = /^([A-Za-z_][\w-]*)(\s*:\s*)(.*)$/.exec(line);
    if (!m || !todo.has(m[1])) return line;
    const value = formatValue(todo.get(m[1]));
    todo.delete(m[1]);
    const comment = m[3].slice(stripComment(m[3]).length).trim(); // "# feature | bug" or ""
    return [`${m[1]}: ${value}`.trimEnd(), comment].filter(Boolean).join('   ');
  });
  for (const [k, v] of todo) updated.push(`${k}: ${formatValue(v)}`.trimEnd());
  return `---${eol}${updated.join(eol)}${eol}---${eol}${body}`;
}

/**
 * Hash of the document body (everything after the frontmatter). Line endings
 * and trailing spaces are normalised so a Windows checkout or an editor's
 * whitespace cleanup doesn't close the approval gate; any real wording change does.
 */
export function bodyHash(text) {
  const { body } = split(text);
  const norm = body.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).join('\n').trim();
  return 'sha256:' + createHash('sha256').update(norm, 'utf8').digest('hex');
}
