// Doc 02 §2: "A PreToolUse hook denies any agent edit to those fields, so the
// agent can't approve itself." Agents may write spec.md (intake does), but
// only the approval hook may set status approved/approved-hold or write
// approved_by / approved_at / spec_hash. Clearing those fields is allowed:
// it can only take an approval away, never grant one.
import fs from 'node:fs';
import path from 'node:path';
import { parse } from '../lib/frontmatter.mjs';
import { isSpecMd } from '../lib/workspace.mjs';
import { deny, shellCommands, toolPaths, WRITE_TOOLS, SHELL_TOOLS } from '../lib/io.mjs';
import { shellWrites } from './protected-files.mjs';

const RECORD_FIELDS = ['approved_by', 'approved_at', 'spec_hash'];
const APPROVED_STATES = new Set(['approved', 'approved-hold']);

/** The file content after this Write/Edit/MultiEdit, or null if it can't be worked out. */
export function contentAfter(input, current) {
  const t = input.tool_input ?? {};
  if (input.tool_name === 'Write') return String(t.content ?? '');
  const edits = input.tool_name === 'MultiEdit' ? (t.edits ?? []) : [t];
  if (current == null) return null;
  let text = current;
  for (const e of edits) {
    const from = String(e.old_string ?? '');
    const to = String(e.new_string ?? '');
    if (!from) return null;
    text = e.replace_all ? text.split(from).join(to) : text.replace(from, () => to);
  }
  return text;
}

/** @returns {string|null} why this change to spec.md is refused */
export function checkSpecChange(before, after) {
  const was = parse(before ?? '');
  const now = parse(after);
  if (APPROVED_STATES.has(now.status) && now.status !== was.status) {
    return `only the person's reply can set status: ${now.status}. Set status: awaiting-approval and ask them.`;
  }
  for (const f of RECORD_FIELDS) {
    const v = now[f] ?? '';
    if (v !== '' && v !== (was[f] ?? '')) return `${f} is written only by Baton's approval hook.`;
  }
  return null;
}

export default function approvalFields(input, ctx) {
  const tool = input.tool_name;
  if (WRITE_TOOLS.has(tool)) {
    for (const p of toolPaths(input).filter(isSpecMd)) {
      if (tool === 'NotebookEdit') return deny('spec.md must be edited with Write or Edit.');
      const abs = path.resolve(ctx.cwd, p);
      const current = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
      const after = contentAfter(input, current);
      if (after == null) continue; // the edit can't apply; the tool itself will fail
      const why = checkSpecChange(current, after);
      if (why) return deny(why);
    }
  }
  if (SHELL_TOOLS.has(tool)) {
    for (const c of shellCommands(input)) {
      const w = shellWrites(c, isSpecMd, /spec\.md/i, 'spec.md');
      if (w) return deny(`${w}. Edit spec.md with the Write/Edit tools so approval fields stay protected.`);
    }
  }
  return null;
}
