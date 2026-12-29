const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const worktrees = require('../worktrees');

const dir = path.join(fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hearth-wt-'))), 'repo');
fs.mkdirSync(dir);
const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
git('init', '-q', '-b', 'main');
git('-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'first');

test('a worktree is added beside the repository, belongs to it and is removed again', async () => {
  const { path: wt } = await worktrees.add(dir, 'feature/x');
  assert.equal(wt, path.join(dir + '.worktrees', 'feature-x'));
  assert.equal(worktrees.mainCheckout(wt), dir);
  assert.equal(worktrees.mainCheckout(dir), '');
  assert.deepEqual((await worktrees.list(wt)).map(w => [w.branch, w.main]), [['main', true], ['feature/x', false]]);

  fs.writeFileSync(path.join(wt, 'new.txt'), '');
  await assert.rejects(worktrees.remove(wt), /uncommitted/);
  fs.rmSync(path.join(wt, 'new.txt'));
  await worktrees.remove(wt);
  assert.equal(fs.existsSync(wt), false);
  // The branch stayed, and can be opened again.
  await worktrees.add(dir, 'feature/x');
});

test('the linked worktrees are those on disk, wherever they are', async () => {
  const away = path.join(path.dirname(dir), 'elsewhere');
  git('worktree', 'add', '-q', '-b', 'away', away);
  const branches = async () => (await worktrees.linked(dir)).map(w => w.branch).sort();
  assert.deepEqual(await branches(), ['away', 'feature/x']);
  assert.ok((await worktrees.linked(away)).some(w => w.path === away));
  // Deleted by hand: git still lists it, as prunable.
  fs.rmSync(away, { recursive: true, force: true });
  assert.deepEqual(await branches(), ['feature/x']);
});

test('bad names and the main checkout are refused', async () => {
  await assert.rejects(worktrees.add(dir, '--force'), /valid branch/);
  await assert.rejects(worktrees.add(dir, 'ok', '--detach'), /valid base/);
  await assert.rejects(worktrees.remove(dir), /linked worktree/);
});
