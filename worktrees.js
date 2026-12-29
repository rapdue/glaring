// The git worktrees of a repository: which checkout a folder belongs to (the sidebar shows a
// worktree's section under the repository's), and listing, adding and removing them.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const git = (cwd, args) => new Promise((resolve, reject) => {
  execFile('git', args, { cwd, timeout: 120000, maxBuffer: 16 * 1024 * 1024, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
    (err, stdout, stderr) => (err ? reject(new Error(String(stderr).trim() || err.message)) : resolve(stdout)));
});

/** The main checkout of the repository dir is a linked worktree of; '' for anything else. */
function mainCheckout(dir) {
  try {
    const own = path.resolve(dir, fs.readFileSync(path.join(dir, '.git'), 'utf8').replace(/^gitdir:/, '').trim());
    // Only a linked worktree has "commondir" (a submodule's .git file does not).
    const common = path.resolve(own, fs.readFileSync(path.join(own, 'commondir'), 'utf8').trim());
    return path.basename(common) === '.git' ? path.dirname(common) : '';
  } catch { return ''; }
}

/** All checkouts of dir's repository, the main one first. */
async function list(dir) {
  const out = await git(dir, ['worktree', 'list', '--porcelain']);
  return out.split(/\r?\n\r?\n/).filter(Boolean).map((block, i) => {
    const value = name => (block.split(/\r?\n/).find(l => l === name || l.startsWith(name + ' ')) || '').slice(name.length + 1);
    const has = name => new RegExp(`^${name}( |$)`, 'm').test(block);
    const at = path.resolve(value('worktree'));
    // A linked worktree's .git file is written once: when the worktree was made.
    let created = 0;
    if (i) try { created = fs.statSync(path.join(at, '.git')).mtimeMs; } catch {}
    return { path: at, branch: value('branch').replace('refs/heads/', ''), main: i === 0, locked: has('locked'), missing: has('prunable'), created };
  });
}

/** The linked worktrees that still exist on disk, without the main checkout. */
const linked = async dir => (await list(dir)).filter(w => !w.main && !w.missing).map(w => ({ path: w.path, branch: w.branch }));

/** A new worktree for the branch (created from base when it is new), beside the main checkout. */
async function add(dir, branch, base = '') {
  const name = String(branch || '').trim();
  // Also refuses names starting with "-", which git would read as an option.
  await git(dir, ['check-ref-format', '--branch', name]).catch(() => { throw new Error('Not a valid branch name: ' + name); });
  const main = (await list(dir))[0].path;
  const target = path.join(main + '.worktrees', name.replace(/[\\/]+/g, '-'));
  if (fs.existsSync(target)) throw new Error('Folder exists already: ' + target);
  const exists = await git(dir, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + name]).then(() => true, () => false);
  const from = String(base || '').trim() || 'HEAD';
  if (!exists && from.startsWith('-')) throw new Error('Not a valid base: ' + from);
  await git(dir, ['worktree', 'add', ...(exists ? [target, name] : ['-b', name, target, from])]);
  return { path: target };
}

/** Throws when the worktree may not be removed: the main one, locked, or with uncommitted files. */
async function removable(dir) {
  const own = (await list(dir)).find(w => path.relative(w.path, dir) === '');
  if (!own || own.main) throw new Error('Not a linked worktree: ' + dir);
  if (own.locked) throw new Error('The worktree is locked');
  if ((await git(dir, ['status', '--porcelain'])).trim()) throw new Error('The worktree has uncommitted changes');
  return own;
}

/** Removes a clean worktree; its branch stays. */
async function remove(dir) {
  const own = await removable(dir);
  const main = mainCheckout(own.path);
  // Its terminals are closed just before; Windows keeps the folder until their processes are gone.
  for (let i = 0; ; i++) {
    try { await git(main, ['worktree', 'remove', own.path]); return; }
    catch (e) {
      if (i >= 10 || !fs.existsSync(path.join(own.path, '.git'))) throw e;
      await new Promise(r => setTimeout(r, 300));
    }
  }
}

module.exports = { mainCheckout, list, linked, add, removable, remove };
