// Ticket folder layout, the active-ticket record and the approval gate (doc 02).
//
// The active ticket is written only by the UserPromptSubmit hook when the
// person types `/baton:run <id>`, so agents can't switch which ticket the gate checks.
import fs from 'node:fs';
import path from 'node:path';
import { parse, bodyHash } from './frontmatter.mjs';

export const TICKET_ID = /^[a-z0-9][a-z0-9._-]*$/;
export const normalizeId = (id) => String(id ?? '').trim().toLowerCase();

export const ticketDir = (root, id) => path.join(root, 'tickets', normalizeId(id));
export const specPath = (root, id) => path.join(ticketDir(root, id), 'spec.md');
export const planPath = (root, id) => path.join(ticketDir(root, id), 'plan.md');
const activePath = (root) => path.join(root, '.baton', 'active.json');

export function readActive(root) {
  try { return JSON.parse(fs.readFileSync(activePath(root), 'utf8')); } catch { return null; }
}

export function writeActive(root, id) {
  fs.mkdirSync(path.dirname(activePath(root)), { recursive: true });
  const rec = { ticket: normalizeId(id), since: new Date().toISOString() };
  fs.writeFileSync(activePath(root), JSON.stringify(rec, null, 2) + '\n');
  return rec;
}

export function readSpec(root, id) {
  const p = specPath(root, id);
  if (!fs.existsSync(p)) return null;
  const text = fs.readFileSync(p, 'utf8');
  return { path: p, text, fm: parse(text), hash: bodyHash(text) };
}

/**
 * Is building allowed for this ticket? Open only when the person approved it
 * (status: approved, recorded by the hook) and the spec body is unchanged since.
 * @returns {{ open: boolean, reason: string, status?: string }}
 */
export function gate(root, id) {
  if (!root) return { open: false, reason: 'no Baton workspace (baton.config.json) found' };
  if (!id) return { open: false, reason: 'no active ticket; the person starts one with /baton:run <id>' };
  const spec = readSpec(root, id);
  if (!spec) return { open: false, reason: `tickets/${id}/spec.md does not exist yet; run intake first` };
  const { status, spec_hash: approvedHash, approved_by: by } = spec.fm;
  if (status === 'approved-hold') return { open: false, status, reason: `${id} is approved but on hold; the person resumes it with /baton:build ${id}` };
  if (status !== 'approved') return { open: false, status, reason: `${id} is not approved (status: ${status || 'none'})` };
  if (!by || !approvedHash) return { open: false, status, reason: `${id} has status approved but no approval record; approval must come from the person's reply` };
  if (approvedHash !== spec.hash) return { open: false, status, reason: `tickets/${id}/spec.md changed after it was approved; the person must approve it again` };
  return { open: true, status, reason: `${id} approved by ${by}` };
}

/** Role of a Baton stage agent from the hook's agent_type ("baton:implementer" → "implementer"). */
export const roleOf = (agentType) => /(?:^|:)(intake|planner|implementer|reviewer)$/.exec(String(agentType ?? ''))?.[1] ?? null;

/** Everything a guard needs about the active ticket, or null. */
export function activeTicket(root) {
  if (!root) return null;
  const id = readActive(root)?.ticket;
  if (!id) return null;
  const spec = readSpec(root, id);
  const pp = planPath(root, id);
  const planText = fs.existsSync(pp) ? fs.readFileSync(pp, 'utf8') : null;
  return { id, spec, planText, planPath: pp, dir: ticketDir(root, id) };
}

/** Workspace-relative folder of a repo, from baton.config.json (defaults to its name). */
export const repoPath = (config, repo) => String(config?.repos?.[repo]?.path ?? repo).replace(/\\/g, '/').replace(/\/+$/, '');
