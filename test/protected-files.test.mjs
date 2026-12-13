import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../hooks/guards/index.mjs';
import { bash, ps, fileTool } from './helpers.mjs';

const decision = (input) => evaluate(input)?.decision ?? 'allow';

test('file tools cannot write ticket.md (any path style)', () => {
  for (const tool of ['Write', 'Edit', 'MultiEdit']) {
    assert.equal(decision(fileTool(tool, 'C:\\ws\\tickets\\sdpl-182\\ticket.md')), 'deny', tool);
    assert.equal(decision(fileTool(tool, '/ws/tickets/sdpl-182/ticket.md')), 'deny', tool);
    assert.equal(decision(fileTool(tool, 'tickets/SDPL-182/TICKET.md')), 'deny', tool);
  }
  assert.equal(decision(fileTool('Write', '/ws/tickets/sdpl-182/spec.md')), 'allow');
  assert.equal(decision(fileTool('Read', '/ws/tickets/sdpl-182/ticket.md')), 'allow', 'reading is fine');
  assert.equal(decision(fileTool('Write', '/ws/docs/ticket.md')), 'allow', 'only tickets/<id>/ticket.md');
});

test('shell commands cannot change ticket.md', () => {
  for (const cmd of [
    'echo hi > tickets/a/ticket.md',
    'echo hi >> tickets/a/ticket.md',
    "sed -i 's/a/b/' tickets/a/ticket.md",
    'rm tickets/a/ticket.md',
    'mv tickets/a/ticket.md /tmp/x',
    'cp other.md tickets/a/ticket.md',
    'echo x | tee tickets/a/ticket.md',
    'git checkout -- tickets/a/ticket.md',
    `node -e "require('fs').writeFileSync('tickets/a/ticket.md','x')"`,
    `python -c "open('tickets/a/ticket.md','w').write('x')"`,
  ]) assert.equal(decision(bash(cmd)), 'deny', cmd);
  for (const cmd of ['Set-Content tickets\\a\\ticket.md x', '"x" | Out-File -FilePath tickets/a/ticket.md', 'Remove-Item tickets/a/ticket.md'])
    assert.equal(decision(ps(cmd)), 'deny', cmd);
  for (const cmd of ['cat tickets/a/ticket.md', 'cp tickets/a/ticket.md /tmp/copy.md', 'grep AC tickets/a/ticket.md', 'git add tickets/a/ticket.md', 'git diff tickets/a/ticket.md'])
    assert.equal(decision(bash(cmd)), 'allow', cmd);
});

test('.env files cannot be read by tools or shell', () => {
  for (const p of ['/ws/backend/.env', 'C:\\ws\\backend\\.env.production', '.env.local'])
    assert.equal(decision(fileTool('Read', p)), 'deny', p);
  assert.equal(decision({ tool_name: 'Grep', tool_input: { pattern: 'KEY', path: 'backend/.env' }, cwd: process.cwd() }), 'deny');
  for (const cmd of ['cat backend/.env', 'source .env', 'grep KEY .env.production', 'cp .env /tmp/x', `node -e "require('fs').readFileSync('.env')"`, 'head -5 < .env'])
    assert.equal(decision(bash(cmd)), 'deny', cmd);
  assert.equal(decision(ps('Get-Content backend\\.env')), 'deny');
  for (const p of ['/ws/backend/.env.example', '/ws/backend/.env.sample', '/ws/backend/env.ts', '/ws/.envrc.md'])
    assert.equal(decision(fileTool('Read', p)), 'allow', p);
  assert.equal(decision(bash('cat .env.example')), 'allow');
});
