import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { allowRules, mergeSettings } from '../scripts/workspace-settings.mjs';
import { evaluate } from '../hooks/guards/index.mjs';
import { findBanned } from '../hooks/guards/banned-patterns.mjs';
import { tmpDir, git, buildFixture } from './helpers.mjs';

const init = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'init-workspace.mjs');

test('allow rules cover read-only git and configured checks, never commit or push', () => {
  const rules = allowRules({ repos: { backend: { checks: ['npm run test'] } } });
  for (const r of ['Bash(git status)', 'Bash(git -C * diff *)', 'Bash(git -C * add *)', 'Bash(npm run test)', 'Bash(npm run test *)'])
    assert.ok(rules.includes(r), r);
  assert.ok(!rules.some((r) => /commit|push|reset|checkout/.test(r)));
});

test('mergeSettings keeps the person\'s rules and mode, adds Baton\'s', () => {
  const s = mergeSettings({ permissions: { defaultMode: 'default', allow: ['Bash(make *)'], deny: ['Read(./secret)'] }, model: 'x' }, {});
  assert.equal(s.permissions.defaultMode, 'default');
  assert.equal(s.permissions.disableBypassPermissionsMode, 'disable');
  assert.ok(s.permissions.allow.includes('Bash(make *)') && s.permissions.allow.includes('Bash(git status)'));
  assert.deepEqual(s.permissions.deny, ['Read(./secret)', 'Read(./**/.env)', 'Read(./**/.env.*)']);
  assert.equal(s.model, 'x');
  assert.equal(mergeSettings({}, {}).permissions.defaultMode, 'acceptEdits');
});

test('baton-init writes settings and the ui-conventions skill for a frontend repo', () => {
  const ws = tmpDir('baton-init-');
  for (const r of ['frontend', 'backend']) {
    fs.mkdirSync(path.join(ws, r));
    git(path.join(ws, r), 'init', '-q');
    fs.writeFileSync(path.join(ws, r, 'package.json'), JSON.stringify({ scripts: { test: 'x' } }));
  }
  fs.mkdirSync(path.join(ws, '.claude'));
  fs.writeFileSync(path.join(ws, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash(make *)'] } }));
  execFileSync(process.execPath, [init, ws], { encoding: 'utf8' });
  const s = JSON.parse(fs.readFileSync(path.join(ws, '.claude', 'settings.json'), 'utf8'));
  assert.ok(s.permissions.allow.includes('Bash(make *)'), 'kept existing rule');
  assert.ok(s.permissions.allow.includes('Bash(npm run test)'), 'added check');
  assert.ok(fs.existsSync(path.join(ws, '.claude', 'skills', 'ui-conventions', 'SKILL.md')));
  const cfg = JSON.parse(fs.readFileSync(path.join(ws, 'baton.config.json'), 'utf8'));
  assert.deepEqual(cfg.repoOrder, ['backend', 'frontend']);
});

test('banned patterns: matched per repo and file glob, with exceptions', () => {
  const rules = [{ pattern: '#[0-9a-fA-F]{3,8}\\b', files: ['src/**'], except: ['src/ui/tokens.mjs'], message: 'use tokens' }];
  assert.match(findBanned('a\nstyle="color:#fff"', rules, 'src/x.mjs'), /use tokens.*#fff/);
  assert.equal(findBanned('color:#fff', rules, 'src/ui/tokens.mjs'), null);
  assert.equal(findBanned('color:#fff', rules, 'test/x.mjs'), null);
  assert.match(findBanned('x', [{ pattern: '(' }], 'a'), /invalid pattern/);
});

test('banned-patterns guard applies to the implementer and reviewer only', async () => {
  const { root, be } = await buildFixture();
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'baton.config.json'), 'utf8'));
  cfg.repos.backend.bannedPatterns = [{ pattern: 'console\\.log', message: 'no console.log' }];
  fs.writeFileSync(path.join(root, 'baton.config.json'), JSON.stringify(cfg));
  const w = (agent_type, content) => evaluate({ tool_name: 'Write', tool_input: { file_path: path.join(be, 'src', 'a.mjs'), content }, cwd: root, agent_type });
  assert.match(w('baton:implementer', 'console.log(1)')?.reason ?? '', /backend rule: no console\.log/);
  assert.equal(w(undefined, 'console.log(1)'), null, 'main session not policed');
  const edit = evaluate({ tool_name: 'Edit', tool_input: { file_path: path.join(be, 'src', 'a.mjs'), old_string: 'a = 1', new_string: 'a = 1; console.log(a)' }, cwd: root, agent_type: 'baton:reviewer' });
  assert.match(edit?.reason ?? '', /no console\.log/);
});
