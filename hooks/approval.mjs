// Records consent from the person's own typed reply (doc 02 "Consent").
//
// Runs on UserPromptSubmit, which fires only for what the person types, so
// an agent can never produce an approval. The hook — not the agent — writes
// status / approved_by / approved_at / spec_hash into spec.md, and the
// approval-fields guard stops agents from writing those fields themselves.
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { findWorkspaceRoot } from './lib/workspace.mjs';
import { setFields } from './lib/frontmatter.mjs';
import { TICKET_ID, normalizeId, ticketDir, readActive, writeActive, readSpec } from './lib/ticket.mjs';

// Approval must be unambiguous: the whole reply has to be one of these.
// "yes but change X" is deliberately NOT an approval.
const APPROVE = new Set([
  'approve and build', 'approve build', 'approve', 'approved', 'yes', 'y', 'lgtm', 'ok', 'okay',
  'go', 'go ahead', 'build', 'build it', 'yes build', 'yes approve', 'yes approve and build', 'approve and build it',
]);
const HOLD = new Set([
  'approve build later', 'approve and build later', 'approve but build later', 'approve later', 'approved build later',
  'build later', 'later', 'hold', 'approve hold', 'approve and hold', 'yes build later', 'ok build later',
]);
const CHANGE = /^(change|changes|no|nope|edit|update|revise|fix|reject|redo)\b/;

export function normalizeReply(text) {
  return String(text ?? '').toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ').trim()
    .replace(/\s+(please|thanks|thank you|pls)$/, '');
}

/** @returns {'approved'|'approved-hold'|'changes-requested'|null} */
export function parseReply(text) {
  const r = normalizeReply(text);
  if (APPROVE.has(r)) return 'approved';
  if (HOLD.has(r)) return 'approved-hold';
  if (CHANGE.test(r)) return 'changes-requested';
  return null;
}

// `/baton:run <id>` starts or resumes a ticket; `/baton:build <id>` starts one
// approved with "build later". (The `baton:` prefix is optional, as Claude Code
// accepts a plugin command without it when the name is unique.)
const BATON_CMD = /^\s*\/(?:baton:)?(run|build)\s+(\S+)/i;

function gitUser(root) {
  const get = (k) => { try { return execFileSync('git', ['-C', root, 'config', k], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
  const name = get('user.name') || os.userInfo().username;
  const email = get('user.email');
  return email ? `${name} <${email}>` : name;
}

function record(spec, status, root, now) {
  const fields = { status, approved_by: gitUser(root), approved_at: now.toISOString(), spec_hash: spec.hash };
  fs.writeFileSync(spec.path, setFields(spec.text, fields));
  return fields;
}

/**
 * @param {{ prompt: string, cwd: string }} input UserPromptSubmit event
 * @returns {null | { context?: string, message?: string }} what to tell Claude (context) and the person (message)
 */
export function handlePrompt(input, now = new Date()) {
  const root = findWorkspaceRoot(input.cwd || process.cwd());
  if (!root) return null;
  const prompt = String(input.prompt ?? '');

  // 1. The person starts or resumes a ticket: remember it as the active ticket.
  const cmd = BATON_CMD.exec(prompt);
  if (cmd) {
    const id = normalizeId(cmd[2]);
    if (!TICKET_ID.test(id) || !fs.existsSync(ticketDir(root, id))) return null; // the command itself reports the problem
    writeActive(root, id);
    if (cmd[1].toLowerCase() !== 'build') return null;

    // `/baton:build <id>` releases a ticket the person approved with "build later".
    const spec = readSpec(root, id);
    if (spec?.fm.status !== 'approved-hold') return null;
    if (spec.fm.spec_hash !== spec.hash) {
      return {
        context: `Baton: ${id}'s spec.md changed after it was approved for later, so it was NOT released for building. Show the person the refined ticket summary again and ask for approval.`,
        message: `Baton: ${id} spec changed since approval; approve it again.`,
      };
    }
    const f = record(spec, 'approved', root, now);
    return {
      context: `Baton: the person released ${id} for building (approved_by: ${f.approved_by}). Continue /baton:run ${id} from the planner stage.`,
      message: `Baton: ${id} approved for building by ${f.approved_by}.`,
    };
  }

  // 2. A reply while the active ticket's spec is waiting for approval.
  const active = readActive(root);
  if (!active?.ticket) return null;
  const id = active.ticket;
  const spec = readSpec(root, id);
  if (spec?.fm.status !== 'awaiting-approval') return null;

  const decision = parseReply(prompt);
  if (decision === 'approved' || decision === 'approved-hold') {
    const f = record(spec, decision, root, now);
    const next = decision === 'approved'
      ? `Continue /baton:run ${id} from the planner stage.`
      : `Do not start the planner. Tell the person they can start building later with /baton:build ${id}.`;
    return {
      context: `Baton: the person's reply was recorded as ${decision} for ${id} (approved_by: ${f.approved_by}, at ${f.approved_at}). ${next}`,
      message: `Baton: ${id} ${decision === 'approved' ? 'approved & build' : 'approved, build later'} — recorded for ${f.approved_by}.`,
    };
  }
  if (decision === 'changes-requested') {
    fs.writeFileSync(spec.path, setFields(spec.text, { status: 'changes-requested' }));
    return {
      context: `Baton: the person asked for changes to ${id}'s refined ticket. Their request is the message above. Run the intake agent again for ${id} with that request, then ask for approval again.`,
    };
  }
  return {
    context: `Baton: ${id}'s refined ticket is awaiting approval and this reply was NOT recorded as an approval. If it's a question, answer it, then ask again. Approval only counts when the person's whole reply is "Approve & build" or "Approve, build later"; "Change …" requests changes.`,
  };
}
