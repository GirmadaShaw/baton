// Runs a task's Check commands in its repo. Only commands that are the repo's
// configured checks (baton.config.json) run; see isAllowedCheck in plan.mjs.
import path from 'node:path';
import { execSync } from 'node:child_process';
import { checkCommands, isAllowedCheck } from './plan.mjs';
import { repoPath } from './ticket.mjs';

function run(cmd, cwd) {
  try {
    execSync(cmd, { cwd, stdio: ['ignore', 'pipe', 'pipe'], timeout: 5 * 60 * 1000, encoding: 'utf8' });
    return null;
  } catch (e) {
    const out = `${e.stdout ?? ''}\n${e.stderr ?? ''}`.trim().split(/\r?\n/).slice(-25).join('\n');
    return out || e.message;
  }
}

/** @returns {{ ran: string[], skipped: string[], failures: string[] }} */
export function runTaskChecks(task, root, config) {
  const repoChecks = config?.repos?.[task.repo]?.checks ?? [];
  const cwd = path.join(root, repoPath(config, task.repo));
  const ran = []; const skipped = []; const failures = [];
  for (const cmd of checkCommands(task)) {
    if (!isAllowedCheck(cmd, repoChecks)) { skipped.push(cmd); continue; }
    ran.push(cmd);
    const err = run(cmd, cwd);
    if (err) failures.push(`$ ${cmd}\n${err}`);
  }
  return { ran, skipped, failures };
}
