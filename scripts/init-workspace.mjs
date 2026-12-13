#!/usr/bin/env node
// Scaffolds a Baton workspace repo (design doc 10) in the target folder.
// Usage: node init-workspace.mjs [workspaceDir] [--project "Name"]
//
// It never overwrites a file a person wrote and never commits: the person
// reviews what changed and commits it themselves.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mergeSettings } from './workspace-settings.mjs';

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const templates = path.join(pluginRoot, 'templates', 'workspace');

const args = process.argv.slice(2);
const projectFlag = args.indexOf('--project');
const project = projectFlag >= 0 ? args[projectFlag + 1] : null;
const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--project');
const ws = path.resolve(positional[0] ?? process.cwd());

// Folders that are never treated as code repos even if they hold a .git.
const NOT_REPOS = new Set(['tickets', 'work', '.claude', '.git', 'node_modules']);
const ROLES = { infra: 'infrastructure', backend: 'backend services and API', frontend: 'web UI' };
// Doc 03: blockers first, so infra deploys before backend, backend before frontend.
const ORDER = ['infra', 'backend', 'frontend'];

const log = [];
const note = (s) => log.push(s);

function git(cwd, ...a) {
  return execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function detectRepos() {
  return fs.readdirSync(ws, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !NOT_REPOS.has(d.name) && fs.existsSync(path.join(ws, d.name, '.git')))
    .map((d) => d.name)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
const rank = (name) => (ORDER.includes(name) ? ORDER.indexOf(name) : ORDER.length);

// Best-effort guess of each repo's test/lint/build commands. People correct
// them in baton.config.json; the Stop hook and reviewer run whatever is there.
function detectChecks(repoDir) {
  const checks = [];
  const pkgPath = path.join(repoDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const scripts = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).scripts ?? {};
    for (const s of ['lint', 'typecheck', 'test', 'build']) if (scripts[s]) checks.push(`npm run ${s}`);
  }
  if (fs.existsSync(path.join(repoDir, 'pyproject.toml')) || fs.existsSync(path.join(repoDir, 'pytest.ini'))) checks.push('pytest');
  if (fs.readdirSync(repoDir).some((f) => f.endsWith('.tf'))) checks.push('terraform validate');
  if (fs.existsSync(path.join(repoDir, 'Makefile')) && checks.length === 0) checks.push('make test');
  return checks;
}

function writeIfAbsent(rel, content) {
  const p = path.join(ws, rel);
  if (fs.existsSync(p)) { note(`kept existing ${rel}`); return false; }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  note(`created ${rel}`);
  return true;
}

function main() {
  if (!fs.existsSync(ws)) throw new Error(`Folder not found: ${ws}`);

  if (!fs.existsSync(path.join(ws, '.git'))) {
    git(ws, 'init', '-q', '-b', 'main');
    note('initialised workspace git repo (branch main)');
  }

  const repos = detectRepos();
  if (repos.length === 0) note('WARNING: no code repos found. Clone backend/frontend/infra into this folder, then run init again.');

  // baton.config.json: what the hooks read. Merge so hand edits survive re-runs.
  const cfgPath = path.join(ws, 'baton.config.json');
  const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {};
  cfg.baseBranch ??= 'main';
  cfg.prTarget ??= 'stage';
  cfg.protectedBranches ??= ['main', 'stage'];
  cfg.repoOrder ??= repos;
  cfg.repos ??= {};
  for (const r of repos) {
    if (!cfg.repos[r]) {
      cfg.repos[r] = { path: r, checks: detectChecks(path.join(ws, r)) };
      note(`added repo ${r} (checks: ${cfg.repos[r].checks.join(', ') || 'none found, fill in'})`);
    }
    if (!cfg.repoOrder.includes(r)) cfg.repoOrder.push(r);
  }
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
  note('wrote baton.config.json');

  // .gitignore: the code repos are separate git repos, never part of this one.
  const giPath = path.join(ws, '.gitignore');
  const existing = fs.existsSync(giPath) ? fs.readFileSync(giPath, 'utf8').split(/\r?\n/) : [];
  const wanted = [...repos.map((r) => `${r}/`), 'work/', '.baton/', 'tickets/*/.baton/'];
  const missing = wanted.filter((w) => !existing.includes(w));
  if (missing.length) {
    const prefix = existing.length && existing.at(-1) !== '' ? '\n' : '';
    fs.appendFileSync(giPath, prefix + '# Baton: code repos and run state are not part of the workspace repo\n' + missing.join('\n') + '\n');
    note(`.gitignore += ${missing.join(' ')}`);
  }

  const rows = repos.map((r) => `| ${r} | \`${r}/\` | ${ROLES[r] ?? '(describe)'} | ${cfg.repos[r].checks.map((c) => `\`${c}\``).join(', ') || '(fill in)'} |`);
  const claudeMd = fs.readFileSync(path.join(templates, 'CLAUDE.md'), 'utf8')
    .replace('{{PROJECT}}', project ?? path.basename(ws))
    .replace('{{REPO_ROWS}}', rows.join('\n') || '| (none yet) | | | |');
  if (!writeIfAbsent('CLAUDE.md', claudeMd)) note('  → CLAUDE.md exists; compare it with templates/workspace/CLAUDE.md in the plugin');

  writeIfAbsent('tickets/.gitkeep', '');
  // Settings: fewer routine prompts (hooks enforce scope; commits still ask),
  // bypass mode off, .env reads denied. Merged, so the person's own rules stay.
  const settingsPath = path.join(ws, '.claude', 'settings.json');
  const hadSettings = fs.existsSync(settingsPath);
  const settings = mergeSettings(hadSettings ? JSON.parse(fs.readFileSync(settingsPath, 'utf8')) : {}, cfg);
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
  note(`${hadSettings ? 'merged Baton rules into' : 'created'} .claude/settings.json (${settings.permissions.allow.length} allow rules, edits accepted, bypass mode disabled, .env reads denied)`);

  // UI conventions skill for frontend repos (doc 04): a template the team fills in.
  if (repos.includes('frontend')) {
    if (writeIfAbsent('.claude/skills/ui-conventions/SKILL.md', fs.readFileSync(path.join(templates, '.claude', 'skills', 'ui-conventions', 'SKILL.md'), 'utf8'))) {
      note('  → fill in .claude/skills/ui-conventions/SKILL.md (tokens, components, golden examples)');
    }
  }

  console.log(`Baton workspace: ${ws}\n- ${log.join('\n- ')}\n\nNext: review the changes, commit them in the workspace repo, then paste a ticket into tickets/<id>/ticket.md.`);
}

try { main(); } catch (e) { console.error(`baton-init failed: ${e.message}`); process.exit(1); }
