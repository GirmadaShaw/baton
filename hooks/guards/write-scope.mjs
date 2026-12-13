// Doc 06 §2 "Agent write scope": each stage agent may change only its own
// output. Intake: tickets/<active>/spec.md. Planner: tickets/<active>/plan.md,
// and the plan must pass validatePlan before it is written. Neither may run
// shell commands. (Implementer and reviewer scopes arrive in steps 5 and 6.)
//
// The main session is not scoped: the person may use Claude normally.
import fs from 'node:fs';
import path from 'node:path';
import { normPath } from '../lib/workspace.mjs';
import { readActive, specPath, planPath } from '../lib/ticket.mjs';
import { validatePlan } from '../lib/plan.mjs';
import { deny, toolPaths, WRITE_TOOLS, SHELL_TOOLS } from '../lib/io.mjs';
import { contentAfter } from './approval-fields.mjs';

const role = (agentType) => /(?:^|:)(intake|planner|implementer|reviewer)$/.exec(String(agentType ?? ''))?.[1] ?? null;

function checkPlanContent(input, file, ctx) {
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const after = contentAfter(input, current);
  if (after == null) return null; // edit can't apply; the tool reports it
  const spec = fs.readFileSync(specPath(ctx.root, readActive(ctx.root).ticket), 'utf8');
  const { errors } = validatePlan(after, spec, ctx.config ?? {});
  return errors.length ? `plan.md does not follow the plan rules yet:\n- ${errors.join('\n- ')}` : null;
}

export default function writeScope(input, ctx) {
  const r = role(input.agent_type);
  if (r !== 'intake' && r !== 'planner') return null;
  const tool = input.tool_name;
  if (SHELL_TOOLS.has(tool)) return deny(`the ${r} agent does not run shell commands; read files with Read, Grep and Glob.`);
  if (!WRITE_TOOLS.has(tool)) return null;

  const id = ctx.root ? readActive(ctx.root)?.ticket : null;
  if (!id) return deny(`no active ticket; the person starts one with /baton:run <id>.`);
  const allowed = r === 'intake' ? specPath(ctx.root, id) : planPath(ctx.root, id);
  const target = normPath(allowed);
  for (const p of toolPaths(input)) {
    if (normPath(p, ctx.cwd) !== target) {
      return deny(`the ${r} agent may only write ${path.relative(ctx.root, allowed).replace(/\\/g, '/')}.`);
    }
  }
  if (r === 'planner') {
    const why = checkPlanContent(input, allowed, ctx);
    if (why) return deny(why);
  }
  return null;
}
