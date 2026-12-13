// Hook plumbing: read the JSON event from stdin and answer in the format
// Claude Code expects. See https://code.claude.com/docs/en/hooks
import { parseCommandLine } from './shell.mjs';

export function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { data += c; });
    process.stdin.on('end', () => resolve(data));
  });
}

/** Guards return one of these, or null to stay silent. */
export const deny = (reason) => ({ decision: 'deny', reason });
export const ask = (reason) => ({ decision: 'ask', reason });
/** Skip the permission prompt. Only for narrow, verified-safe cases. */
export const allow = (reason) => ({ decision: 'allow', reason });

/** Most restrictive result wins: deny > ask > allow > nothing. Reasons of the same rank are joined. */
export function combine(results) {
  const list = results.filter(Boolean);
  for (const d of ['deny', 'ask', 'allow']) {
    const hits = list.filter((r) => r.decision === d);
    if (hits.length) return { decision: d, reason: hits.map((h) => h.reason).join('\n\n') };
  }
  return null;
}

export function preToolUseOutput(result) {
  if (!result) return '';
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: result.decision,
      permissionDecisionReason: `Baton: ${result.reason}`,
    },
  });
}

/** The shell commands inside a Bash or PowerShell tool call; [] for other tools. */
export function shellCommands(input) {
  const cmd = input?.tool_input?.command;
  if (typeof cmd !== 'string') return [];
  return parseCommandLine(cmd, { powershell: input.tool_name === 'PowerShell' });
}

/** File paths a file tool will touch (Write/Edit/MultiEdit/NotebookEdit/Read/Grep/Glob). */
export function toolPaths(input) {
  const t = input?.tool_input ?? {};
  return [t.file_path, t.notebook_path, t.path].filter((p) => typeof p === 'string' && p);
}

export const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
export const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
