// Doc 05 "Minimal fixes" and doc 06 write scope for the reviewer: it may
// change only files this ticket already changed (from git: <base>...HEAD in
// each touched repo), plan.md (review-fix lines; tasks fixed), evidence, the
// approval summary, and qa-report.md, which must pass validateQa.
import fs from 'node:fs';
import path from 'node:path';
import { relToRoot } from '../lib/workspace.mjs';
import { activeTicket, roleOf, repoPath } from '../lib/ticket.mjs';
import { reviewFixes } from '../lib/plan.mjs';
import { changedFiles, specReposInOrder } from '../lib/changes.mjs';
import { validateQa } from '../lib/qa.mjs';
import { parseGit } from '../lib/git.mjs';
import { deny, toolPaths, shellCommands, WRITE_TOOLS, SHELL_TOOLS } from '../lib/io.mjs';
import { contentAfter } from './approval-fields.mjs';
import { forbiddenGit, checkPlanEdit } from './task-scope.mjs';

/** What the QA validator needs to know about this ticket's changes. */
export function qaContext(root, config, t) {
  const changes = changedFiles(root, config, specReposInOrder(t.spec, config));
  const touched = changes.filter((c) => c.committed.length).map((c) => c.repo);
  return {
    specText: t.spec?.text ?? '',
    mergeOrder: touched,
    infraTouched: touched.includes('infra'),
    fixShas: reviewFixes(t.planText).filter((f) => f.sha).map((f) => f.sha),
    changes,
  };
}

export default function reviewScope(input, ctx) {
  if (roleOf(input.agent_type) !== 'reviewer') return null;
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
  const ticketRel = `tickets/${t.id}/`;
  const qa = qaContext(ctx.root, ctx.config ?? {}, t);

  for (const p of toolPaths(input)) {
    const rel = relToRoot(p, ctx.root, ctx.cwd);
    if (rel == null) return deny(`${p} is outside the workspace.`);
    if (rel === `${ticketRel}plan.md`) {
      const why = checkPlanEdit(input, t.planPath, t.planText);
      if (why) return deny(why);
      continue;
    }
    if (rel === `${ticketRel}qa-report.md`) {
      const file = path.join(t.dir, 'qa-report.md');
      const after = contentAfter(input, fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
      if (after == null) continue;
      const errors = validateQa(after, qa);
      if (errors.length) return deny(`qa-report.md is not complete yet:\n- ${errors.join('\n- ')}`);
      continue;
    }
    if (rel.startsWith(`${ticketRel}evidence/`) || rel === `${ticketRel}.baton/commit.md`) continue;

    const hit = qa.changes.find((c) => rel.toLowerCase().startsWith(repoPath(ctx.config, c.repo).toLowerCase() + '/'));
    if (!hit) return deny(`the reviewer may only change files this ticket already changed; ${rel} is not in a touched repo.`);
    const inRepo = rel.slice(repoPath(ctx.config, hit.repo).length + 1);
    if (!hit.committed.some((f) => f.toLowerCase() === inRepo.toLowerCase())) {
      return deny(`${hit.repo}/${inRepo} was not changed by this ticket. The reviewer fixes only files the ticket already changed; report anything else in the QA report instead.`);
    }
  }
  return null;
}
