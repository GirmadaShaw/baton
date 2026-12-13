// Doc 04 "Done means checked": when the implementer tries to finish, run the
// task's Check commands itself (not the agent's word for it). A failing check
// sends the agent back to fix it. Only checks configured for the repo in
// baton.config.json are run (see isAllowedCheck), so an agent-written plan
// can't make this hook run arbitrary commands.
import fs from 'node:fs';
import path from 'node:path';
import { findWorkspaceRoot, loadConfig } from './lib/workspace.mjs';
import { activeTicket, roleOf, repoPath } from './lib/ticket.mjs';
import { parsePlan, currentTask, lastCommittedTask, reviewFixes } from './lib/plan.mjs';
import { validateQa } from './lib/qa.mjs';
import { qaContext } from './guards/review-scope.mjs';
import { runTaskChecks } from './lib/checks.mjs';

const MAX_BLOCKS = 2; // per agent run, so a check that can't pass doesn't loop forever

function countBlock(dir, agentId) {
  const f = path.join(dir, '.baton', 'stop-blocks.json');
  let data = {};
  try { data = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* first block */ }
  data[agentId] = (data[agentId] ?? 0) + 1;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(data));
  return data[agentId];
}

/**
 * @param {object} input SubagentStop event
 * @returns {null | { block: string } | { note: string }}
 */
export function onImplementerStop(input) {
  if (roleOf(input.agent_type) === 'reviewer') return onReviewerStop(input);
  if (roleOf(input.agent_type) !== 'implementer') return null;
  const root = findWorkspaceRoot(input.cwd || process.cwd());
  const t = activeTicket(root);
  if (!t?.planText) return null;
  const plan = parsePlan(t.planText);
  if (plan.fm.status === 'blocked') return null; // stopping to ask the person is the right thing

  const block = (reason) => (countBlock(t.dir, input.agent_id ?? 'unknown') > MAX_BLOCKS
    ? { note: `Baton: ${reason} (not blocking again; tell the person).` }
    : { block: reason });

  const cur = currentTask(t.planText);
  if (cur?.state === 'ready-to-commit') {
    return block(`${cur.task.id} is ticked in plan.md but not committed. Ask for commit approval; if the person said stop, set plan status: blocked with a "## Blocked" question instead.`);
  }
  const task = lastCommittedTask(t.planText);
  if (!task) return null;

  const { failures } = runTaskChecks(task, root, loadConfig(root) ?? {});
  if (!failures.length) return null;
  return block(`${task.id}'s check failed in ${task.repo}. It passed when committed, so something changed since. Run it again; if it still fails, set plan status: blocked and explain under "## Blocked".\n\n${failures.join('\n\n')}`);
}

/**
 * The reviewer may finish only with every fix committed and a complete
 * qa-report.md (doc 05): the report is the reviewer's whole output.
 */
export function onReviewerStop(input) {
  const root = findWorkspaceRoot(input.cwd || process.cwd());
  const t = activeTicket(root);
  if (!t?.planText) return null;
  const block = (reason) => (countBlock(t.dir, input.agent_id ?? 'unknown') > MAX_BLOCKS
    ? { note: `Baton: ${reason} (not blocking again; tell the person).` }
    : { block: reason });
  const pending = reviewFixes(t.planText).find((f) => f.done && !f.committed);
  if (pending) return block(`${pending.id} is ticked under "Review fixes" but not committed. Ask for approval, or remove the line and report the problem in the QA report.`);
  const qaFile = path.join(t.dir, 'qa-report.md');
  if (!fs.existsSync(qaFile)) return block('write tickets/<id>/qa-report.md before finishing.');
  const errors = validateQa(fs.readFileSync(qaFile, 'utf8'), qaContext(root, loadConfig(root) ?? {}, t));
  if (errors.length) return block(`qa-report.md is not complete:\n- ${errors.join('\n- ')}`);
  return null;
}
