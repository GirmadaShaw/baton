// The ordered list of PreToolUse guards and how their answers combine.
// Fails closed: if a guard throws, the call is denied with the error, because
// a guard that silently stops working is worse than a visible false alarm.
import { combine, deny } from '../lib/io.mjs';
import { workspaceContext } from '../lib/workspace.mjs';
import destructive from './destructive.mjs';
import protectedFiles from './protected-files.mjs';
import approvalFields from './approval-fields.mjs';
import approvalGate from './gate.mjs';
import writeScope from './write-scope.mjs';
import taskScope from './task-scope.mjs';
import commitApproval from './commit-approval.mjs';
import foreground from './foreground.mjs';
import reviewScope from './review-scope.mjs';
import bannedPatterns from './banned-patterns.mjs';

export const GUARDS = [destructive, protectedFiles, approvalFields, approvalGate, writeScope, taskScope, commitApproval, foreground, reviewScope, bannedPatterns];

export function evaluate(input, guards = GUARDS) {
  const ctx = workspaceContext(input.cwd || process.cwd());
  const results = [];
  for (const guard of guards) {
    try {
      results.push(guard(input, ctx));
    } catch (e) {
      results.push(deny(`guard "${guard.name}" failed (${e.message}); the call was blocked to stay safe. Report this to the Baton owner.`));
    }
  }
  return combine(results);
}
