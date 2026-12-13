// Doc 04 "Following existing UI patterns" → lint hook: ban raw colour values,
// legacy imports and similar, per repo, from baton.config.json:
//   repos.<repo>.bannedPatterns: [{ pattern, message, files?, except?, flags? }]
// Checks the text an agent is about to write (Write content, Edit new_string)
// and feeds the reason back so it fixes the code itself. Applies to Baton's
// implementer and reviewer; the person's own edits aren't policed.
import { relToRoot } from '../lib/workspace.mjs';
import { roleOf, repoPath } from '../lib/ticket.mjs';
import { matchesAny } from '../lib/glob.mjs';
import { deny, WRITE_TOOLS } from '../lib/io.mjs';

/** The new text this tool call introduces. */
function newText(input) {
  const t = input.tool_input ?? {};
  if (input.tool_name === 'Write') return String(t.content ?? '');
  if (input.tool_name === 'MultiEdit') return (t.edits ?? []).map((e) => e.new_string ?? '').join('\n');
  if (input.tool_name === 'NotebookEdit') return String(t.new_source ?? '');
  return String(t.new_string ?? '');
}

/** @returns {string|null} why the text breaks a rule */
export function findBanned(text, rules, inRepoPath) {
  for (const r of rules ?? []) {
    if (!r?.pattern) continue;
    if (r.files && !matchesAny(inRepoPath, [].concat(r.files))) continue;
    if (r.except && matchesAny(inRepoPath, [].concat(r.except))) continue;
    let re;
    try { re = new RegExp(r.pattern, r.flags ?? ''); } catch { return `bannedPatterns has an invalid pattern ${JSON.stringify(r.pattern)}; fix baton.config.json`; }
    const lines = text.split(/\r?\n/);
    const i = lines.findIndex((l) => re.test(l));
    if (i >= 0) return `${r.message ?? `matches banned pattern ${r.pattern}`} (in: ${lines[i].trim().slice(0, 120)})`;
  }
  return null;
}

export default function bannedPatterns(input, ctx) {
  const role = roleOf(input.agent_type);
  if (role !== 'implementer' && role !== 'reviewer') return null;
  if (!WRITE_TOOLS.has(input.tool_name) || !ctx.root) return null;
  const file = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  if (!file) return null;
  const rel = relToRoot(file, ctx.root, ctx.cwd);
  if (rel == null) return null;
  for (const [repo, conf] of Object.entries(ctx.config?.repos ?? {})) {
    const prefix = repoPath(ctx.config, repo).toLowerCase() + '/';
    if (!rel.toLowerCase().startsWith(prefix) || !conf.bannedPatterns?.length) continue;
    const why = findBanned(newText(input), conf.bannedPatterns, rel.slice(prefix.length));
    if (why) return deny(`${repo} rule: ${why}. Follow the existing pattern (see the ui-conventions skill / repo CLAUDE.md).`);
  }
  return null;
}
