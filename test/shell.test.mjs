import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommandLine } from '../hooks/lib/shell.mjs';
import { parseGit } from '../hooks/lib/git.mjs';
import path from 'node:path';

const argvs = (s, o) => parseCommandLine(s, o).map((c) => c.argv);

test('splits chains, pipes and separators', () => {
  assert.deepEqual(argvs('npm test && git push origin main; echo hi | cat'), [
    ['npm', 'test'], ['git', 'push', 'origin', 'main'], ['echo', 'hi'], ['cat'],
  ]);
  assert.deepEqual(argvs('a || b & c\nd'), [['a'], ['b'], ['c'], ['d']]);
});

test('keeps quoted text together and strips quotes', () => {
  assert.deepEqual(argvs(`git commit -m "fix: a && b" -m 'x; y'`), [['git', 'commit', '-m', 'fix: a && b', '-m', 'x; y']]);
  assert.deepEqual(argvs('echo "say \\"hi\\""'), [['echo', 'say "hi"']]);
});

test('finds commands nested in $(...), backticks and subshells', () => {
  const all = argvs('echo $(git push -f) `rm -rf x` (cd a && git push)');
  assert.ok(all.some((a) => a.join(' ') === 'git push -f'));
  assert.ok(all.some((a) => a.join(' ') === 'rm -rf x'));
  assert.ok(all.some((a) => a.join(' ') === 'git push'));
});

test('unwraps env assignments, wrappers and keywords', () => {
  assert.deepEqual(argvs('FOO=1 sudo -u bob timeout 30 git push'), [['git', 'push']]);
  assert.deepEqual(argvs('if true; then git push; fi'), [['true'], ['git', 'push'], []].filter((a) => a.length));
});

test('recurses into bash -c, powershell -Command, cmd /c and eval', () => {
  const all = (s) => argvs(s).map((a) => a.join(' '));
  assert.ok(all(`bash -lc "git push --force"`).includes('git push --force'));
  assert.ok(all(`powershell -NoProfile -Command "git push origin stage"`).includes('git push origin stage'));
  assert.ok(all('cmd /c rd /s /q build').includes('rd /s /q build'));
  assert.ok(all(`eval 'git push -f'`).includes('git push -f'));
});

test('records redirect targets, ignores fd duplication', () => {
  const [c] = parseCommandLine('echo x > tickets/a/ticket.md 2>&1');
  assert.deepEqual(c.argv, ['echo', 'x']);
  assert.deepEqual(c.redirects, [{ op: '>', target: 'tickets/a/ticket.md' }]);
  const [d] = parseCommandLine('cat < in.txt >> out.txt');
  assert.deepEqual(d.redirects.map((r) => r.op + r.target), ['<in.txt', '>>out.txt']);
});

test('PowerShell mode: backslash is literal, backtick escapes', () => {
  assert.deepEqual(argvs('Remove-Item C:\\work\\x -Recurse', { powershell: true }), [['Remove-Item', 'C:\\work\\x', '-Recurse']]);
});

test('ignores comments', () => {
  assert.deepEqual(argvs('git status # git push -f'), [['git', 'status']]);
});

test('parseGit resolves -C (cumulative), -c and the subcommand', () => {
  const g = parseGit(['git', '-C', 'backend', '-c', 'user.name=x', '-C', 'sub', 'commit', '-m', 'm'], '/ws');
  assert.equal(g.sub, 'commit');
  assert.deepEqual(g.args, ['-m', 'm']);
  assert.equal(g.dir, path.resolve('/ws', 'backend', 'sub'));
  assert.deepEqual(g.configs, ['user.name=x']);
  assert.equal(parseGit(['/usr/bin/git.exe', 'push'], '/ws').sub, 'push');
  assert.equal(parseGit(['gitk'], '/ws'), null);
});
