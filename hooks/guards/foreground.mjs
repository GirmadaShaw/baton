// Doc 00 "One agent at a time" and doc 04 commit approvals: Baton's stage
// agents must run in the foreground, one at a time. A background agent
// can't show the person its commit approval prompts.
import { deny } from '../lib/io.mjs';
import { roleOf } from '../lib/ticket.mjs';

export default function foreground(input) {
  if (input.tool_name !== 'Agent' && input.tool_name !== 'Task') return null;
  const t = input.tool_input ?? {};
  if (!roleOf(t.subagent_type)) return null;
  if (t.run_in_background) return deny(`run ${t.subagent_type} in the foreground (run_in_background: false): Baton runs one agent at a time and its approvals must reach the person.`);
  if (t.isolation) return deny(`run ${t.subagent_type} without isolation; Baton works on the workspace's own branches.`);
  return null;
}
