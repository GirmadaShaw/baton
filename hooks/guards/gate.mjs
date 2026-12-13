// Doc 02 §3 "The gate": the planner, implementer and reviewer can't change
// anything unless the active ticket's spec is approved and unchanged since.
// Reading is always allowed. Any later edit to the spec changes its hash and
// closes the gate until the person approves again.
import { gate, readActive } from '../lib/ticket.mjs';
import { deny, WRITE_TOOLS, SHELL_TOOLS } from '../lib/io.mjs';

// Plugin agents arrive namespaced ("baton:planner"); project copies don't.
const GATED_AGENT = /(^|:)(planner|implementer|reviewer)$/;

export const isGatedAgent = (agentType) => GATED_AGENT.test(String(agentType ?? ''));

export default function approvalGate(input, ctx) {
  if (!isGatedAgent(input.agent_type)) return null;
  if (!WRITE_TOOLS.has(input.tool_name) && !SHELL_TOOLS.has(input.tool_name)) return null;
  const g = gate(ctx.root, ctx.root ? readActive(ctx.root)?.ticket : null);
  return g.open ? null : deny(`gate closed: ${g.reason}. Stop and report this; do not work around it.`);
}
