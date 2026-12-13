import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../hooks/guards/index.mjs';
import { bash, ps, repoWithRemote } from './helpers.mjs';

const decision = (input) => evaluate(input)?.decision ?? 'allow';

test('blocks force pushes in every spelling', () => {
  const repo = repoWithRemote('feature/x');
  for (const cmd of [
    'git push --force origin feature/x',
    'git push -f origin feature/x',
    'git push -uf origin feature/x',
    'git push --force-with-lease origin feature/x',
    'git push --force-with-lease=feature/x:abc origin feature/x',
    'git push origin +feature/x',
    'git -C . push -f',
    'cd backend && git push --force',
    `bash -c "git push -f"`,
  ]) assert.equal(decision(bash(cmd, repo)), 'deny', cmd);
});

test('blocks pushes to protected branches, explicit or implicit', () => {
  const feature = repoWithRemote('feature/x');
  for (const cmd of [
    'git push origin stage',
    'git push origin main',
    'git push origin HEAD:main',
    'git push origin feature/x:refs/heads/stage',
    'git push origin feature/x:stage',
    'git push --all origin',
    'git push --mirror origin',
    'git push origin :feature/old',
    'git push --delete origin feature/old',
    'npm test && git push origin stage',
  ]) assert.equal(decision(bash(cmd, feature)), 'deny', cmd);

  const onMain = repoWithRemote('main', { upstream: 'main' });
  assert.equal(decision(bash('git push', onMain)), 'deny', 'bare push on main');
  assert.equal(decision(bash('git push origin', onMain)), 'deny', 'push origin on main');
  assert.equal(decision(bash('git push origin HEAD', onMain)), 'deny', 'HEAD on main');

  const tracksMain = repoWithRemote('feature/y', { upstream: 'main' });
  assert.equal(decision(bash('git push', tracksMain)), 'deny', 'feature branch tracking main');
});

test('allows normal feature-branch pushes and other git commands', () => {
  const repo = repoWithRemote('feature/x', { upstream: 'feature/x' });
  for (const cmd of [
    'git push',
    'git push origin feature/x',
    'git push -u origin feature/x',
    'git push origin HEAD',
    'git push origin HEAD:feature/x',
    'git push -o ci.skip origin feature/x',
    'git status && git log --oneline -3',
    'echo "git push origin main"',
  ]) assert.equal(decision(bash(cmd, repo)), 'allow', cmd);
  // Mentioning a forbidden command in a commit message is fine; the commit itself asks for approval.
  assert.equal(decision(bash('git commit -m "docs: mention git push --force is blocked"', repo)), 'ask');
});

test('protected branches from baton.config.json are added to the defaults', async () => {
  const { default: fs } = await import('node:fs');
  const { default: path } = await import('node:path');
  const repo = repoWithRemote('feature/x');
  fs.writeFileSync(path.join(repo, 'baton.config.json'), JSON.stringify({ protectedBranches: ['release'] }));
  assert.equal(decision(bash('git push origin feature/x:release', repo)), 'deny');
  assert.equal(decision(bash('git push origin feature/x:main', repo)), 'deny', 'defaults still apply');
});

test('blocks rm -rf and recursive force deletes on every shell', () => {
  for (const cmd of ['rm -rf build', 'rm -fr build', 'rm -r -f build', 'rm --recursive --force build', 'sudo rm -Rf /', 'cmd /c rd /s /q build', 'find . -name x | xargs rm -rf'])
    assert.equal(decision(bash(cmd)), 'deny', cmd);
  for (const cmd of ['Remove-Item build -Recurse -Force', 'rm build -r -fo', 'ri -Recurse -Force build', 'del /s /q build'])
    assert.equal(decision(ps(cmd)), 'deny', cmd);
  for (const cmd of ['rm build/out.txt', 'rm -r emptydir', 'rm -f a.txt'])
    assert.equal(decision(bash(cmd)), 'allow', cmd);
  assert.equal(decision(ps('Remove-Item build\\out.txt')), 'allow');
});

test('blocks database drops and resets', () => {
  for (const cmd of [
    `psql -c "DROP TABLE orders"`,
    `mysql -e 'drop database app'`,
    'dropdb app',
    'npx prisma migrate reset',
    'bin/rails db:drop',
    'redis-cli FLUSHALL',
    `psql -c "truncate table orders"`,
  ]) assert.equal(decision(bash(cmd)), 'deny', cmd);
  assert.equal(decision(bash('npx prisma migrate dev')), 'allow');
  assert.equal(decision(bash('grep -rn "drop" src/')), 'allow');
});

test('non-shell tools are ignored by this guard', () => {
  assert.equal(decision({ tool_name: 'Write', tool_input: { file_path: 'migrations/1.sql', content: 'DROP TABLE x' }, cwd: process.cwd() }), 'allow');
});
