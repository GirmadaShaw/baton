// Doc 04 "Commit approval" and "Enforcement": every git commit needs the
// person's approval through Claude Code's own permission prompt ("ask").
//
// For the implementer the hook first checks, itself, everything the person
// shouldn't have to: plan.md updated first, right repo and branch, only the
// task's files staged, a traceable Conventional Commit message, and a
// summary of exactly 3 points. Only then does it ask, showing that summary.
// "No" in the prompt (with feedback) is the person's "change …".
import fs from 'node:fs';
import path from 'node:path';
import { parseGit, parseCommitArgs, filesToCommit, repoTop, currentBranch, gitLines } from '../lib/git.mjs';
import { samePath } from '../lib/workspace.mjs';
import { activeTicket, roleOf, repoPath } from '../lib/ticket.mjs';
import { currentTask, reviewFixes, specAcs } from '../lib/plan.mjs';
import { changedFiles } from '../lib/changes.mjs';
import { matchesAny } from '../lib/glob.mjs';
import { runTaskChecks } from '../lib/checks.mjs';
import { deny, ask, allow, shellCommands, SHELL_TOOLS } from '../lib/io.mjs';

const CONVENTIONAL = /^(feat|fix|chore|refactor|test|docs|perf|build|ci|style|revert)(\([\w./-]+\))?!?: \S.{0,98}$/;

/** @returns {string[]} problems with the message for this task */
export function checkCommitMessage(message, { ticket, task, total }) {
  const errors = [];
  const lines = String(message ?? '').replace(/\r\n/g, '\n').split('\n');
  const subject = lines[0].trim();
  if (!CONVENTIONAL.test(subject)) errors.push(`first line must be a Conventional Commit, e.g. "feat(api): stream filtered orders as CSV" (got "${subject}")`);
  const trailer = (name) => lines.map((l) => new RegExp(`^${name}:\\s*(.+)$`, 'i').exec(l.trim())?.[1]).find(Boolean);
  const refs = trailer('Refs');
  if (!refs || refs.trim().toUpperCase() !== String(ticket).toUpperCase()) errors.push(`add the trailer "Refs: ${String(ticket).toUpperCase()}"`);
  const t = trailer('Task');
  if (!t || t.trim().toUpperCase() !== `${task.id}/${total}`) errors.push(`add the trailer "Task: ${task.id}/${total}"`);
  if (!task.blocker || task.acs.length) {
    const acc = trailer('Acceptance') ?? '';
    const listed = [...acc.matchAll(/AC-(\d+)/gi)].map((m) => Number(m[1]));
    if (!listed.length) errors.push(`add the trailer "Acceptance: ${task.acs.map((a) => `AC-${a}`).join(', ')}"`);
    else if (listed.some((a) => !task.acs.includes(a))) errors.push(`Acceptance lists ACs that ${task.id} doesn't cover (it covers ${task.acs.map((a) => `AC-${a}`).join(', ')})`);
  }
  return errors;
}

/** tickets/<id>/.baton/commit.md: a title line and exactly 3 "- " points. */
export function readCommitSummary(file) {
  if (!fs.existsSync(file)) return { error: 'write the approval summary to tickets/<id>/.baton/commit.md first: one title line, then exactly 3 "- " points (what changed, what to be careful about, how it was checked)' };
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const title = lines.find((l) => !l.startsWith('-'))?.replace(/^#+\s*/, '');
  const points = lines.filter((l) => /^[-*]\s+/.test(l)).map((l) => l.replace(/^[-*]\s+/, ''));
  if (!title || points.length !== 3) return { error: `tickets/<id>/.baton/commit.md must have one title line and exactly 3 "- " points (found ${points.length})` };
  if (points.some((p) => p.length > 160)) return { error: 'keep each of the 3 points under ~25 words; long points get skimmed' };
  return { title, points };
}

function implementerCommit(g, commit, ctx, t) {
  if (!t?.planText) return deny('no plan.md for the active ticket.');
  const cur = currentTask(t.planText);
  if (!cur) return deny('every task in plan.md is already committed.');
  const { task, total } = cur;
  if (cur.state !== 'ready-to-commit') {
    return deny(`update plan.md first: tick "- [x] ${task.id} · ${task.repo} · pending" in Progress and add any decision line, then commit.`);
  }
  const repoDir = path.join(ctx.root, repoPath(ctx.config, task.repo));
  const top = repoTop(g.dir);
  if (!top || !samePath(top, repoDir)) return deny(`${task.id} belongs to the ${task.repo} repo; commit with git -C ${repoPath(ctx.config, task.repo)}.`);
  const branch = currentBranch(g.dir);
  if (branch !== `feature/${t.id}`) return deny(`commit on branch feature/${t.id} (current: ${branch}).`);
  if (commit.amend || commit.reuse) return deny('do not amend or reuse commits; make a new commit for this task.');
  if (commit.noVerify) return deny('do not skip git hooks (--no-verify).');
  if (commit.file != null || commit.message == null) return deny('pass the message with -m (subject, body, trailers) so it can be checked before approval.');

  const msgErrors = checkCommitMessage(commit.message, { ticket: t.spec?.fm.ticket ?? t.id, task, total });
  if (msgErrors.length) return deny(`fix the commit message:\n- ${msgErrors.join('\n- ')}`);

  const files = filesToCommit(g.dir, commit);
  if (!files.length) return deny('nothing is staged; git add the task\'s files first.');
  const outside = files.filter((f) => !matchesAny(f, task.files));
  if (outside.length) return deny(`these files are outside ${task.id}'s file list (${task.files.join(', ')}): ${outside.join(', ')}. Unstage them, or stop and ask the person.`);

  const summary = readCommitSummary(path.join(t.dir, '.baton', 'commit.md'));
  if (summary.error) return deny(summary.error);
  // Done means checked: run the task's checks now, so what the person approves already passes.
  const checks = runTaskChecks(task, ctx.root, ctx.config ?? {});
  if (checks.failures.length) return deny(`${task.id}'s checks fail; fix them before asking for approval:\n\n${checks.failures.join('\n\n')}`);
  const checked = checks.ran.length ? `Checks passed (run by Baton): ${checks.ran.join(', ')}` : 'No configured check to run';
  const stat = gitLines(g.dir, 'diff', '--cached', '--shortstat')[0] ?? `${files.length} files`;
  const subject = commit.message.split(/\r?\n/)[0];
  return ask([
    `${task.id}/${total} · ${task.repo} — ${summary.title}`,
    ...summary.points.map((p) => `• ${p}`),
    '',
    `Commit: ${subject}  (${stat.trim()})`,
    checked,
    'Approve? (No + a note = change …)',
  ].join('\n'));
}

// Doc 05: reviewer fixes are "small fixes only". Bigger changes are reported, not fixed.
export const MAX_FIX_LINES = 30;

/** @returns {string[]} problems with a reviewer fix commit message */
export function checkFixMessage(message, { ticket, fixId, specAcList }) {
  const errors = [];
  const lines = String(message ?? '').replace(/\r\n/g, '\n').split('\n');
  if (!/^fix\(review\): \S/.test(lines[0].trim())) errors.push(`first line must start with "fix(review): " (got "${lines[0].trim()}")`);
  const trailer = (name) => lines.map((l) => new RegExp(`^${name}:\\s*(.+)$`, 'i').exec(l.trim())?.[1]).find(Boolean);
  if (String(trailer('Refs') ?? '').trim().toUpperCase() !== String(ticket).toUpperCase()) errors.push(`add the trailer "Refs: ${String(ticket).toUpperCase()}"`);
  if (String(trailer('Task') ?? '').trim().toUpperCase() !== fixId) errors.push(`add the trailer "Task: ${fixId}"`);
  const acc = trailer('Acceptance');
  if (acc && [...acc.matchAll(/AC-(\d+)/gi)].some((m) => !specAcList.includes(Number(m[1])))) errors.push('Acceptance lists an AC that is not in the spec');
  return errors;
}

function reviewerCommit(g, commit, ctx, t) {
  if (!t?.planText) return deny('no plan.md for the active ticket.');
  const pending = reviewFixes(t.planText).find((f) => f.done && !f.committed);
  if (!pending) return deny('update plan.md first: under "## Review fixes" add "- [x] R<n> · <repo> · pending", then commit.');
  const specRepos = [].concat(t.spec?.fm.repos ?? []).map((r) => String(r).toLowerCase());
  if (!specRepos.includes(pending.repo)) return deny(`${pending.id}'s repo "${pending.repo}" is not one of the approved repos (${specRepos.join(', ')}).`);
  const repoDir = path.join(ctx.root, repoPath(ctx.config, pending.repo));
  const top = repoTop(g.dir);
  if (!top || !samePath(top, repoDir)) return deny(`${pending.id} is in the ${pending.repo} repo; commit with git -C ${repoPath(ctx.config, pending.repo)}.`);
  if (currentBranch(g.dir) !== `feature/${t.id}`) return deny(`commit on branch feature/${t.id}.`);
  if (commit.amend || commit.reuse) return deny('do not amend or reuse commits; make a new fix commit.');
  if (commit.noVerify) return deny('do not skip git hooks (--no-verify).');
  if (commit.file != null || commit.message == null) return deny('pass the message with -m so it can be checked before approval.');

  const specAcList = specAcs(t.spec?.text ?? '');
  const msgErrors = checkFixMessage(commit.message, { ticket: t.spec?.fm.ticket ?? t.id, fixId: pending.id, specAcList });
  if (msgErrors.length) return deny(`fix the commit message:\n- ${msgErrors.join('\n- ')}`);

  const files = filesToCommit(g.dir, commit);
  if (!files.length) return deny('nothing is staged; git add the fixed files first.');
  const [changes] = changedFiles(ctx.root, ctx.config ?? {}, [pending.repo]);
  const outside = files.filter((f) => !changes.committed.some((c) => c.toLowerCase() === f.toLowerCase()));
  if (outside.length) return deny(`reviewer fixes may only touch files this ticket already changed; not allowed: ${outside.join(', ')}. Report it in the QA report instead.`);
  const stat = gitLines(g.dir, 'diff', '--cached', '--shortstat')[0] ?? '';
  const changed = [...stat.matchAll(/(\d+) (insertion|deletion)/g)].reduce((n, m) => n + Number(m[1]), 0);
  if (changed > MAX_FIX_LINES) return deny(`this fix changes ${changed} lines; reviewer fixes are small (≤ ${MAX_FIX_LINES} lines). Unstage it and report the problem in the QA report instead.`);

  const summary = readCommitSummary(path.join(t.dir, '.baton', 'commit.md'));
  if (summary.error) return deny(summary.error);
  const repoChecks = ctx.config?.repos?.[pending.repo]?.checks ?? [];
  const checks = runTaskChecks({ repo: pending.repo, check: repoChecks.join('; ') }, ctx.root, ctx.config ?? {});
  if (checks.failures.length) return deny(`${pending.repo}'s checks fail with this fix:\n\n${checks.failures.join('\n\n')}`);
  return ask([
    `${pending.id} · ${pending.repo} — reviewer fix: ${summary.title}`,
    ...summary.points.map((p) => `• ${p}`),
    '',
    `Commit: ${commit.message.split(/\r?\n/)[0]}  (${stat.trim()})`,
    checks.ran.length ? `Checks passed (run by Baton): ${checks.ran.join(', ')}` : 'No configured check to run',
    'Approve? (No + a note = change …)',
  ].join('\n'));
}

export default function commitApproval(input, ctx) {
  if (!SHELL_TOOLS.has(input.tool_name)) return null;
  const commits = shellCommands(input).map((c) => parseGit(c.argv, ctx.cwd)).filter((g) => g?.sub === 'commit');
  if (!commits.length) return null;
  if (commits.length > 1) return deny('run one git commit per command, so each commit gets its own approval.');
  const g = commits[0];
  const commit = parseCommitArgs(g.args);
  const t = activeTicket(ctx.root);

  // Bookkeeping in the workspace repo (plan.md progress, evidence) for the
  // active ticket needs no extra approval: it holds no code.
  if (t && ctx.root && !commit.amend) {
    const top = repoTop(g.dir);
    if (top && samePath(top, ctx.root)) {
      const files = filesToCommit(g.dir, commit);
      const prefix = `tickets/${t.id}/`;
      if (files.length && files.every((f) => f.toLowerCase().startsWith(prefix) && !/\/ticket\.md$/i.test(f))) {
        return allow(`bookkeeping commit for ${t.id} (${files.length} file(s) in ${prefix}).`);
      }
    }
  }

  if (roleOf(input.agent_type) === 'implementer') return implementerCommit(g, commit, ctx, t);
  if (roleOf(input.agent_type) === 'reviewer') return reviewerCommit(g, commit, ctx, t);

  const subject = commit.message?.split(/\r?\n/)[0] ?? '(message from editor or file)';
  return ask(`commit approval needed.\nCommit: ${subject}\nIn: ${g.dir}`);
}
