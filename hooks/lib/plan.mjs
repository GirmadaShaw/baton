// Reads plan.md (doc 03) and checks it against the approved spec and the
// workspace config. The implementer's task-scope guard (step 5) uses the
// same parser, so what the planner writes is exactly what gets enforced.
import { parse, split } from './frontmatter.mjs';

const SIZE_LIMIT = { S: 2, M: 6, L: 10 };

/** Section body under "## <title>" (up to the next "## "), or ''. */
export function section(text, title) {
  const lines = String(text ?? '').split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^##\\s+${title}\\b`, 'i').test(l));
  if (start < 0) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^##\s/.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const unwrap = (s) => s.replace(/`/g, '').trim();

/** "AC-1, AC-3" / "AC-1..3" / "AC-1–AC-3" / "blocker" → { acs: [1,3], blocker } */
export function parseAcs(cell) {
  const acs = new Set();
  const s = String(cell ?? '');
  for (const m of s.matchAll(/AC-(\d+)\s*(?:\.\.|–|-|to)\s*(?:AC-)?(\d+)/gi)) {
    for (let i = Number(m[1]); i <= Number(m[2]); i++) acs.add(i);
  }
  for (const m of s.matchAll(/AC-(\d+)/gi)) acs.add(Number(m[1]));
  return { acs: [...acs].sort((a, b) => a - b), blocker: /\bblocker\b/i.test(s) };
}

/** "src/a.ts, tests/**" → ['src/a.ts', 'tests/**'] */
export const parseFiles = (cell) => String(cell ?? '').split(/[,;]|<br\s*\/?>/i).map(unwrap).filter((f) => f && f !== '—' && f !== '-');

export function parsePlan(text) {
  const fm = parse(text);
  const { body } = split(String(text ?? ''));
  const rows = section(body, 'Tasks').split(/\r?\n/).filter((l) => l.trim().startsWith('|'));
  const tasks = [];
  if (rows.length >= 2) {
    const head = cells(rows[0]).map((h) => h.toLowerCase());
    const col = (name) => head.findIndex((h) => h.startsWith(name));
    const ix = { id: col('id'), repo: col('repo'), title: col('title'), acs: col('ac'), files: col('file'), deps: col('depend'), check: col('check') };
    for (const r of rows.slice(1)) {
      if (/^\|?\s*:?-{2,}/.test(r.trim())) continue; // separator row
      const c = cells(r);
      const get = (k) => (ix[k] >= 0 ? c[ix[k]] ?? '' : '');
      const { acs, blocker } = parseAcs(get('acs'));
      tasks.push({
        id: unwrap(get('id')).toUpperCase(),
        repo: unwrap(get('repo')).toLowerCase(),
        title: get('title'),
        acs, blocker,
        files: parseFiles(get('files')),
        depends: (get('deps').match(/T\d+/gi) ?? []).map((d) => d.toUpperCase()),
        check: unwrap(get('check')),
      });
    }
  }
  const progress = [];
  for (const line of section(body, 'Progress').split(/\r?\n/)) {
    const m = /^\s*-\s*\[( |x|X)\]\s*(T\d+)\b(.*)$/.exec(line);
    if (m) progress.push({ id: m[2].toUpperCase(), done: m[1] !== ' ', rest: m[3] });
  }
  return { fm, tasks, progress };
}

/** AC numbers declared in the spec body ("- AC-1: …"). */
export function specAcs(specText) {
  const { body } = split(String(specText ?? ''));
  const out = new Set();
  for (const m of body.matchAll(/^\s*[-*]\s*\**AC-(\d+)/gim)) out.add(Number(m[1]));
  return [...out].sort((a, b) => a - b);
}

/**
 * Checks a plan against doc 03's rules.
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function validatePlan(planText, specText, config = {}) {
  const errors = [];
  const warnings = [];
  const { fm, tasks, progress } = parsePlan(planText);
  const spec = parse(specText);
  const specRepos = [].concat(spec.repos ?? []).map((r) => String(r).toLowerCase());
  const order = (config.repoOrder ?? []).map((r) => r.toLowerCase());

  if (!['ready', 'in-progress', 'blocked', 'done'].includes(fm.status)) errors.push('frontmatter status must be ready | in-progress | blocked | done');
  if (fm.spec_hash !== spec.spec_hash) errors.push(`frontmatter spec_hash must equal the approved spec's spec_hash (${spec.spec_hash || 'missing'})`);
  if (fm.status === 'blocked') return { errors, warnings }; // a blocked plan may be partial; it carries a question instead

  if (!tasks.length) errors.push('no tasks found: "## Tasks" needs a table with columns ID | Repo | Title | ACs | Files | Depends on | Check');
  const seen = new Set();
  tasks.forEach((t, i) => {
    const name = t.id || `row ${i + 1}`;
    if (!/^T\d+$/.test(t.id)) errors.push(`${name}: ID must be T1, T2, …`);
    if (seen.has(t.id)) errors.push(`${name}: duplicate ID`);
    if (t.id !== `T${i + 1}`) errors.push(`${name}: tasks must be numbered in order (expected T${i + 1})`);
    if (!specRepos.includes(t.repo)) errors.push(`${name}: repo "${t.repo}" is not in the approved spec's repos [${specRepos.join(', ')}]`);
    if (!t.acs.length && !t.blocker) errors.push(`${name}: map it to at least one AC, or mark it "blocker"`);
    const specAcList = specAcs(specText);
    for (const a of t.acs) if (!specAcList.includes(a)) errors.push(`${name}: AC-${a} is not in the spec`);
    if (!t.files.length) errors.push(`${name}: list the files it may change (paths or globs, relative to the repo)`);
    if (t.files.some((f) => /^[\\/]|^[A-Za-z]:|\.\./.test(f))) errors.push(`${name}: file paths must be relative to the repo, without ".."`);
    if (t.files.some((f) => /^(\*\*\/?)?\*?$/.test(f))) errors.push(`${name}: a file list of "**" or "*" is not a scope`);
    if (!t.check) errors.push(`${name}: give the check that proves it (command or "screenshot")`);
    for (const d of t.depends) if (!seen.has(d)) errors.push(`${name}: depends on ${d}, which must come earlier`);
    seen.add(t.id);
  });

  const acsCovered = new Set(tasks.flatMap((t) => t.acs));
  for (const a of specAcs(specText)) if (!acsCovered.has(a)) errors.push(`AC-${a} is not covered by any task`);

  for (let i = 1; i < tasks.length; i++) {
    const a = order.indexOf(tasks[i - 1].repo);
    const b = order.indexOf(tasks[i].repo);
    if (a >= 0 && b >= 0 && b < a) warnings.push(`${tasks[i].id} (${tasks[i].repo}) comes after ${tasks[i - 1].id} (${tasks[i - 1].repo}); the usual order is ${order.join(' → ')}. Explain why under Decisions.`);
  }
  const limit = SIZE_LIMIT[String(spec.size).toUpperCase()];
  if (limit && tasks.length > limit) warnings.push(`${tasks.length} tasks for a size ${spec.size} ticket (guide: up to ${limit}); consider merging tasks or splitting the ticket`);

  const progressIds = progress.map((p) => p.id);
  for (const t of tasks) if (!progressIds.includes(t.id)) errors.push(`"## Progress" needs a line "- [ ] ${t.id}"`);
  return { errors, warnings };
}
