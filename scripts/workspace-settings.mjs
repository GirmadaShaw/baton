// Builds the workspace's .claude/settings.json (doc 06 §2, doc 07 "approval fatigue").
//
// Hooks enforce the scopes and every commit asks the person, so routine
// steps shouldn't prompt: file edits are accepted (hooks limit where), and
// read-only git plus each repo's configured checks are allowed. Bypass mode
// is disabled so the hooks' "ask" can't be skipped, and .env reads are denied
// as a second layer behind the protected-files guard.

const READ_ONLY_GIT = ['status', 'diff', 'log', 'show', 'rev-parse', 'branch --show-current', 'ls-files'];

export const ENV_DENY = ['Read(./**/.env)', 'Read(./**/.env.*)'];

/** @param {object} config baton.config.json */
export function allowRules(config) {
  const rules = new Set(['Bash(cd *)']);
  for (const sub of [...READ_ONLY_GIT, 'add']) {
    rules.add(`Bash(git ${sub})`);
    rules.add(`Bash(git ${sub} *)`);
    rules.add(`Bash(git -C * ${sub})`);
    rules.add(`Bash(git -C * ${sub} *)`);
  }
  for (const repo of Object.values(config?.repos ?? {})) {
    for (const check of repo.checks ?? []) {
      rules.add(`Bash(${check})`);
      rules.add(`Bash(${check} *)`);
    }
  }
  return [...rules];
}

/** Merges Baton's rules into existing settings without removing anything the person set. */
export function mergeSettings(existing = {}, config = {}) {
  const s = structuredClone(existing);
  s.permissions ??= {};
  const p = s.permissions;
  p.defaultMode ??= 'acceptEdits';
  p.disableBypassPermissionsMode = 'disable';
  p.allow = [...new Set([...(p.allow ?? []), ...allowRules(config)])];
  p.deny = [...new Set([...(p.deny ?? []), ...ENV_DENY])];
  return s;
}
