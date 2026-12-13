#!/usr/bin/env node
// Builds a throwaway Baton workspace for end-to-end testing (plan step 1/8):
//   <out>/remotes/{backend,frontend,infra}.git   bare "origin" remotes, so `git pull origin main` works
//   <out>/project/                               workspace repo, with backend/ frontend/ infra/ cloned inside
// Each code repo has `main` and `stage` branches, a test and a lint command,
// and just enough code for the demo tickets in project/tickets/.
//
// Usage: node examples/sample-workspace/setup.mjs [outDir] [--force]
// Default outDir: examples/sample-workspace/ws (gitignored).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(here, '..', '..');
const args = process.argv.slice(2);
const force = args.includes('--force');
const out = path.resolve(args.find((a) => !a.startsWith('--')) ?? path.join(here, 'ws'));
const MARKER = '.baton-sample';

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
// A fixed local identity, so the sample never depends on (or changes) global git config.
const IDENT = ['-c', 'user.name=Baton Sample', '-c', 'user.email=sample@baton.invalid'];

function writeTree(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content.replace(/^\n/, ''));
  }
}

// Lint used by every toy repo: no console.log and no raw hex colours in src/.
// Small, but it gives the implementer a real check that can fail.
const LINT = `
import fs from 'node:fs';
import path from 'node:path';
const bad = [];
const walk = (d) => { if (!fs.existsSync(d)) return; for (const f of fs.readdirSync(d, { withFileTypes: true })) {
  const p = path.join(d, f.name);
  if (f.isDirectory()) walk(p);
  else fs.readFileSync(p, 'utf8').split('\\n').forEach((line, i) => {
    if (/console\\.log\\(/.test(line)) bad.push(\`\${p}:\${i + 1} console.log\`);
    if (/#[0-9a-fA-F]{3,6}\\b/.test(line) && !p.includes('tokens')) bad.push(\`\${p}:\${i + 1} raw colour, use tokens\`);
  });
} };
walk('src');
if (bad.length) { console.error(bad.join('\\n')); process.exit(1); }
process.stdout.write('lint ok\\n');
`;

const pkg = (name) => JSON.stringify({ name, private: true, type: 'module', scripts: { lint: 'node scripts/lint.mjs', test: 'node --test "test/**/*.test.mjs"' } }, null, 2) + '\n';

const REPOS = {
  backend: {
    'package.json': pkg('sample-backend'),
    'scripts/lint.mjs': LINT,
    'CLAUDE.md': `
# backend
Plain Node ESM, no framework. Handlers live in src/api/, data in src/data/.
Run: npm run lint && npm test
`,
    'src/data/orders.mjs': `
// In-memory stand-in for the orders table.
export const ORDERS = [
  { id: 1, customer: 'Ada', status: 'paid', total: 120, createdAt: '2026-11-01' },
  { id: 2, customer: 'Grace', status: 'pending', total: 75, createdAt: '2026-11-03' },
  { id: 3, customer: 'Linus', status: 'paid', total: 42, createdAt: '2026-11-05' },
  { id: 4, customer: 'Barbara', status: 'refunded', total: 300, createdAt: '2026-11-08' },
];
`,
    'src/api/orders.mjs': `
import { ORDERS } from '../data/orders.mjs';

// Shared by every orders endpoint so filters behave the same everywhere.
export function buildFilter({ status, minTotal } = {}) {
  return (o) => (status === undefined || o.status === status) && (minTotal == null || o.total >= Number(minTotal));
}

export function listOrders(query = {}) {
  return ORDERS.filter(buildFilter(query));
}

export function handleOrders(url) {
  const q = Object.fromEntries(new URL(url, 'http://x').searchParams);
  return { status: 200, body: JSON.stringify(listOrders(q)) };
}
`,
    'src/server.mjs': `
import http from 'node:http';
import { handleOrders } from './api/orders.mjs';

export const server = http.createServer((req, res) => {
  if (req.url.startsWith('/orders')) {
    const r = handleOrders(req.url);
    res.writeHead(r.status, { 'content-type': 'application/json' }).end(r.body);
    return;
  }
  res.writeHead(404).end();
});
`,
    'test/orders.test.mjs': `
import test from 'node:test';
import assert from 'node:assert/strict';
import { listOrders } from '../src/api/orders.mjs';

test('lists all orders without filters', () => assert.equal(listOrders().length, 4));
test('filters by status', () => assert.deepEqual(listOrders({ status: 'paid' }).map((o) => o.id), [1, 3]));
test('filters by minTotal', () => assert.deepEqual(listOrders({ minTotal: 100 }).map((o) => o.id), [1, 4]));
`,
  },
  frontend: {
    'package.json': pkg('sample-frontend'),
    'scripts/lint.mjs': LINT,
    'CLAUDE.md': `
# frontend
Plain ESM modules that return HTML strings. Colours come from src/ui/tokens.mjs only.
Reuse src/ui/Button.mjs for buttons; don't hand-roll <button> markup.
Run: npm run lint && npm test
`,
    'src/ui/tokens.mjs': `
export const tokens = { primary: '#2457ff', danger: '#c62828', text: '#1d1d1f' };
`,
    'src/ui/Button.mjs': `
import { tokens } from './tokens.mjs';
export const Button = ({ id, label, variant = 'primary' }) =>
  \`<button id="\${id}" style="background:\${tokens[variant]}">\${label}</button>\`;
`,
    'src/api.mjs': `
export function ordersUrl(filters) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) q.set(k, v);
  return \`/orders?\${q}\`;
}
`,
    'src/orders/OrdersToolbar.mjs': `
import { Button } from '../ui/Button.mjs';
const STATUSES = ['', 'paid', 'pending', 'refunded'];
export function OrdersToolbar({ status = '' } = {}) {
  const opts = STATUSES.map((s) => \`<option value="\${s}"\${s === status ? ' selected' : ''}>\${s || 'All'}</option>\`).join('');
  return \`<div class="toolbar"><select id="status">\${opts}</select>\${Button({ id: 'refresh', label: 'Refresh' })}</div>\`;
}
`,
    'test/toolbar.test.mjs': `
import test from 'node:test';
import assert from 'node:assert/strict';
import { OrdersToolbar } from '../src/orders/OrdersToolbar.mjs';
import { ordersUrl } from '../src/api.mjs';

test('toolbar marks the selected status', () => assert.match(OrdersToolbar({ status: 'paid' }), /value="paid" selected/));
test('url carries filters', () => assert.equal(ordersUrl({ status: 'paid' }), '/orders?status=paid'));
`,
  },
  infra: {
    'package.json': JSON.stringify({ name: 'sample-infra', private: true, type: 'module', scripts: { test: 'node scripts/validate.mjs' } }, null, 2) + '\n',
    'CLAUDE.md': `
# infra
services.json declares each service's env vars and limits. Validate with npm test.
`,
    'services.json': JSON.stringify({
      backend: { env: { PORT: '8080', DB_URL: 'from-secret-store' }, limits: { requestTimeoutSeconds: 30 } },
      frontend: { env: { API_BASE: '/api' } },
    }, null, 2) + '\n',
    'scripts/validate.mjs': `
import fs from 'node:fs';
const s = JSON.parse(fs.readFileSync('services.json', 'utf8'));
for (const [name, svc] of Object.entries(s)) {
  if (!svc.env || typeof svc.env !== 'object') { console.error(\`\${name}: env missing\`); process.exit(1); }
}
process.stdout.write('services.json ok\\n');
`,
  },
};

const TICKETS = {
  'export-orders-csv': `
Export orders to CSV

As an ops person I want to download the orders I'm looking at as a CSV so I can do reconciliation in Excel.
Should respect whatever filter is selected. Big exports have been a problem before (timeouts), maybe cap it?
`,
  'fix-all-status-filter': `
Bug: "All" status shows no orders

Steps: Orders page -> pick a status -> switch back to "All". List is empty. Refresh doesn't help.
Expected: all orders. Reported by support, happens every time.
`,
  'raise-backend-timeout': `
Raise backend request timeout to 60s

Reports endpoint is slow on month end, ops asked for 60 seconds instead of 30.
`,
};

const UI_SKILL = `---
name: ui-conventions
description: How UI is built in the sample frontend — tokens, the Button component, the toolbar pattern. Use before creating or changing frontend code.
---

# UI conventions (sample frontend)

**Open the neighbouring modules first and reuse what exists.**

- **Tokens:** colours only from \`frontend/src/ui/tokens.mjs\` (\`tokens.primary\`, \`tokens.danger\`, \`tokens.text\`).
- **Buttons:** always \`Button({ id, label, variant })\` from \`frontend/src/ui/Button.mjs\`; never hand-written \`<button>\`.
- **Golden example:** \`frontend/src/orders/OrdersToolbar.mjs\` — a component is a function returning an HTML string.
- **Tests:** \`node:test\` files in \`frontend/test/\`, asserting on the returned HTML.
- **Evidence:** for UI tasks save the rendered HTML to \`tickets/<id>/evidence/<task>-<what>.html\`.
`;

function main() {
  if (fs.existsSync(out)) {
    if (!force) throw new Error(`${out} exists. Re-run with --force to rebuild it.`);
    // Only delete a folder this script created, never anything else.
    if (!fs.existsSync(path.join(out, MARKER))) throw new Error(`${out} was not created by this script; refusing to delete it.`);
    fs.rmSync(out, { recursive: true, force: true });
  }
  const remotes = path.join(out, 'remotes');
  const project = path.join(out, 'project');
  fs.mkdirSync(remotes, { recursive: true });
  fs.writeFileSync(path.join(out, MARKER), 'created by baton examples/sample-workspace/setup.mjs\n');

  // Seed each remote from a temporary clone, with main and stage at the same commit.
  for (const [name, files] of Object.entries(REPOS)) {
    const bare = path.join(remotes, `${name}.git`);
    git(out, 'init', '-q', '--bare', '-b', 'main', bare);
    const seed = path.join(out, `seed-${name}`);
    git(out, 'clone', '-q', bare, seed);
    git(seed, 'checkout', '-q', '-b', 'main');
    writeTree(seed, files);
    git(seed, 'add', '-A');
    git(seed, ...IDENT, 'commit', '-q', '-m', `chore: initial ${name}`);
    git(seed, 'push', '-q', 'origin', 'main', 'main:stage');
    fs.rmSync(seed, { recursive: true, force: true });
  }

  fs.mkdirSync(project);
  git(project, 'init', '-q', '-b', 'main');
  for (const name of Object.keys(REPOS)) {
    git(project, 'clone', '-q', path.join(remotes, `${name}.git`), name);
    // Commits made during a test run use this identity, not the tester's.
    git(path.join(project, name), 'config', 'user.name', 'Baton Sample');
    git(path.join(project, name), 'config', 'user.email', 'sample@baton.invalid');
  }
  git(project, 'config', 'user.name', 'Baton Sample');
  git(project, 'config', 'user.email', 'sample@baton.invalid');

  execFileSync(process.execPath, [path.join(pluginRoot, 'scripts', 'init-workspace.mjs'), project, '--project', 'Sample Orders'], { stdio: 'inherit' });

  // Project-specific UI rules, as a team would fill them in after init.
  const cfgPath = path.join(project, 'baton.config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.repos.frontend.bannedPatterns = [
    { pattern: '#[0-9a-fA-F]{3,8}\\b', files: ['src/**'], except: ['src/ui/tokens.mjs'], message: 'use colours from src/ui/tokens.mjs, not raw hex values' },
    { pattern: '<button', files: ['src/**'], except: ['src/ui/Button.mjs'], flags: 'i', message: 'use Button from src/ui/Button.mjs instead of hand-written <button> markup' },
  ];
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
  writeTree(project, { '.claude/skills/ui-conventions/SKILL.md': UI_SKILL });

  for (const [id, text] of Object.entries(TICKETS)) writeTree(path.join(project, 'tickets', id), { 'ticket.md': text });
  git(project, 'add', '-A');
  git(project, ...IDENT, 'commit', '-q', '-m', 'chore: baton workspace with demo tickets');

  console.log(`\nSample workspace ready: ${project}\nRun:  cd "${project}" && claude --plugin-dir "${pluginRoot}"\nThen: /baton:run raise-backend-timeout   (smallest; see the other tickets in tickets/)`);
}

try { main(); } catch (e) { console.error(`sample setup failed: ${e.message}`); process.exit(1); }
