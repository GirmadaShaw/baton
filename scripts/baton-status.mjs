#!/usr/bin/env node
// Prints where a ticket stands and which stage /baton should run next.
// Usage: node baton-status.mjs <ticket-id> [build] [--cwd <dir>]
// The /baton:run command embeds this output, so the stage decision is made by
// code reading the files, not by the model's memory of the conversation.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findWorkspaceRoot, loadConfig } from '../hooks/lib/workspace.mjs';
import { TICKET_ID, normalizeId, ticketDir, readSpec, readActive, gate, planPath } from '../hooks/lib/ticket.mjs';
import { validatePlan, parsePlan, currentTask } from '../hooks/lib/plan.mjs';
import { parse } from '../hooks/lib/frontmatter.mjs';

/** Number of "- Q…" items under "## Open questions" in spec.md. */
export function openQuestions(specText) {
  const m = /^## Open questions[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(specText ?? '');
  if (!m) return 0;
  return m[1].split('\n').filter((l) => /^\s*[-*]\s*Q\d+/i.test(l)).length;
}

/** @returns {{ next: string, lines: string[] }} */
export function status(cwd, rawId) {
  const lines = [];
  const out = (next, ...more) => ({ next, lines: [...lines, ...more, `next: ${next}`] });
  const root = findWorkspaceRoot(cwd);
  if (!root) return out('error', 'error: no baton.config.json found here or above. Run /baton:init in the workspace folder first.');
  const id = normalizeId(rawId);
  if (!id) return out('error', 'error: no ticket id given. Usage: /baton:run <ticket-id>');
  if (!TICKET_ID.test(id)) return out('error', `error: "${rawId}" is not a valid ticket id (use the lowercase Jira key, e.g. sdpl-182).`);
  const dir = ticketDir(root, id);
  const rel = (p) => path.relative(root, p).replace(/\\/g, '/');
  lines.push(`ticket: ${id}`, `workspace: ${root}`);
  if (!fs.existsSync(path.join(dir, 'ticket.md'))) {
    return out('error', `error: ${rel(path.join(dir, 'ticket.md'))} not found. Create tickets/${id}/ and paste the ticket text into ticket.md.`);
  }

  const cfg = loadConfig(root) ?? {};
  lines.push(`repos in workspace: ${(cfg.repoOrder ?? Object.keys(cfg.repos ?? {})).join(', ') || '(none configured)'}`);
  const active = readActive(root)?.ticket;
  lines.push(`active ticket: ${active ?? '(none)'}${active && active !== id ? '  ← differs; the person must type /baton:run ' + id + ' to switch' : ''}`);

  const spec = readSpec(root, id);
  if (!spec) return out('intake', 'spec.md: not written yet');
  const { status: st = '', type, size, repos } = spec.fm;
  const q = openQuestions(spec.text);
  lines.push(`spec.md: status ${st || '(none)'}; type ${type || '?'}; size ${size || '?'}; repos ${[].concat(repos ?? []).join(', ') || '?'}; open questions ${q}`);

  if (st === 'changes-requested') return out('intake-revise');
  if (st === 'draft' || st === '') return out(q > 0 ? 'questions' : 'intake');
  if (st === 'awaiting-approval') return out('awaiting-approval');
  if (st === 'approved-hold') return out('on-hold');
  const g = gate(root, id);
  lines.push(`gate: ${g.open ? 'open' : 'closed'} (${g.reason})`);
  if (!g.open) return out(st === 'approved' && spec.fm.spec_hash !== spec.hash ? 'spec-changed' : 'error');
  if (active !== id) return out('error', `error: ${id} is approved but not the active ticket. The person must type /baton:run ${id} to make it active.`);

  const planFile = planPath(root, id);
  if (!fs.existsSync(planFile)) return out('planner', 'plan.md: not written yet');
  const planText = fs.readFileSync(planFile, 'utf8');
  const plan = parsePlan(planText);
  const committed = plan.progress.filter((p) => p.done && /\b[0-9a-f]{7,40}\b/.test(p.rest)).length;
  const cur = currentTask(planText);
  lines.push(`plan.md: status ${plan.fm.status || '?'}; tasks ${plan.tasks.length}; committed ${committed}${cur ? `; current ${cur.task.id} (${cur.state})` : ''}`);
  if (plan.fm.spec_hash !== spec.fm.spec_hash) return out('planner', 'plan.md was made for an older version of the spec; re-plan (mode: new).');
  if (plan.fm.status === 'blocked') return out('plan-blocked');
  const { errors } = validatePlan(planText, spec.text, cfg);
  if (errors.length) return out('planner', `plan.md has problems; re-plan (mode: new):\n- ${errors.join('\n- ')}`);
  if (plan.fm.status === 'done') {
    const qaFile = path.join(dir, 'qa-report.md');
    if (!fs.existsSync(qaFile)) return out('review');
    const qa = parse(fs.readFileSync(qaFile, 'utf8'));
    lines.push(`qa-report.md: verdict ${qa.verdict || '?'}`);
    return out('done');
  }
  return out('implement');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const ci = args.indexOf('--cwd');
  const cwd = ci >= 0 ? args[ci + 1] : process.cwd();
  const id = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--cwd')[0];
  console.log(status(cwd, id).lines.join('\n'));
}
