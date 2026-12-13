// Doc 04 "Enforcement": the implementer may change only the current task's
// files, in that task's repo (which the approved spec lists). It may also
// update plan.md (progress, decisions, status, never the tasks), save
// evidence, and write the approval summary. Git commands that would move,
// rewrite or publish history are refused; the person pushes and opens PRs.
import { relToRoot } from '../lib/workspace.mjs';
import { activeTicket, roleOf, repoPath } from '../lib/ticket.mjs';
import { currentTask, parsePlan } from '../lib/plan.mjs';
import { matchesAny } from '../lib/glob.mjs';
import { parseGit } from '../lib/git.mjs';
import { deny, toolPaths, shellCommands, WRITE_TOOLS, SHELL_TOOLS } from '../lib/io.mjs';
import { contentAfter } from './approval-fields.mjs';

const PLAN_STATUSES = new Set(['ready', 'in-progress', 'blocked', 'done']);

/** @returns {string|null} why this git call is not for the implementer */
export function forbiddenGit(g) {
  const a = g.args;
  switch (g.sub) {
    case 'push': return 'the person pushes the branches and opens the PRs; do not push.';
    case 'rebase': case 'merge': case 'cherry-pick': case 'revert': case 'pull': case 'fetch':
      return `git ${g.sub} changes branch history; stop and ask the person.`;
    case 'switch': return 'stay on feature/<id>; do not switch branches.';
    case 'checkout': return a.includes('--') && !a.some((x) => /^-[bB]$/.test(x)) ? null : 'stay on feature/<id>; use "git checkout -- <file>" only to discard your own change to a file.';
    case 'reset': return a.some((x) => x === '--hard' || x === '--keep' || x === '--merge') ? 'git reset --hard can destroy work; stop and ask the person.' : null;
    case 'branch': return a.some((x) => /^-[dDmMcCf]$|^--(delete|move|copy|force)$/.test(x)) ? 'do not delete, rename or force branches.' : null;
    case 'stash': return 'do not stash; it can hide the person\'s changes.';
    case 'tag': return 'do not create tags.';
    case 'clean': return 'git clean deletes untracked files; stop and ask the person.';
    default: return null;
  }
}

export function checkPlanEdit(input, file, before) {
  const after = contentAfter(input, before);
  if (after == null) return null;
  const a = parsePlan(before ?? '');
  const b = parsePlan(after);
  if (JSON.stringify(a.tasks) !== JSON.stringify(b.tasks)) return 'the tasks table in plan.md is fixed once planned; record changes under "Decisions & surprises", or set status: blocked and ask.';
  if (a.fm.spec_hash !== b.fm.spec_hash || a.fm.ticket !== b.fm.ticket) return 'do not change spec_hash or ticket in plan.md.';
  if (!PLAN_STATUSES.has(b.fm.status)) return 'plan status must be ready | in-progress | blocked | done.';
  return null;
}

export default function taskScope(input, ctx) {
  if (roleOf(input.agent_type) !== 'implementer') return null;
  const tool = input.tool_name;

  if (SHELL_TOOLS.has(tool)) {
    for (const c of shellCommands(input)) {
      const g = parseGit(c.argv, ctx.cwd);
      const why = g && forbiddenGit(g);
      if (why) return deny(why);
    }
    return null;
  }
  if (!WRITE_TOOLS.has(tool)) return null;

  const t = activeTicket(ctx.root);
  if (!t?.planText) return deny('no plan.md for the active ticket.');
  const cur = currentTask(t.planText);
  const ticketRel = `tickets/${t.id}/`;
  for (const p of toolPaths(input)) {
    const rel = relToRoot(p, ctx.root, ctx.cwd);
    if (rel == null) return deny(`${p} is outside the workspace.`);
    if (rel === `${ticketRel}plan.md`) {
      const why = checkPlanEdit(input, t.planPath, t.planText);
      if (why) return deny(why);
      continue;
    }
    if (rel.startsWith(`${ticketRel}evidence/`) || rel === `${ticketRel}.baton/commit.md`) continue;
    if (!cur) return deny('every task is committed; only plan.md and evidence may change now.');
    const repoDir = repoPath(ctx.config, cur.task.repo).toLowerCase();
    const relCmp = rel.toLowerCase();
    if (!relCmp.startsWith(repoDir + '/')) {
      return deny(`${cur.task.id} works in the ${cur.task.repo} repo only (${repoDir}/). If this change is needed, stop: set plan status: blocked and ask the person.`);
    }
    const inRepo = rel.slice(repoDir.length + 1);
    if (!matchesAny(inRepo, cur.task.files)) {
      return deny(`${inRepo} is not in ${cur.task.id}'s file list (${cur.task.files.join(', ')}). If the task really needs it, stop: set plan status: blocked and ask the person.`);
    }
  }
  return null;
}

