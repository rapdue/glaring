// Which of the paths a terminal shows exist here: only those become links.
const fs = require('fs');
const os = require('os');
const path = require('path');

// Looking at a network path already connects to its host, which hands it the Windows login.
const NETWORK = /^[\\/]{2}/;

/** The file or folder a path means, relative ones in the first of the folders that has it, or null. */
function resolvePath(text, bases, platform = process.platform) {
  let p = String(text || '');
  if (/^~([\\/]|$)/.test(p)) p = os.homedir() + p.slice(1);
  // Git Bash writes C:\work as /c/work.
  if (platform === 'win32') p = p.replace(/^\/([a-z])(?=\/|$)/i, '$1:/');
  if (!p || NETWORK.test(p)) return null;
  for (const base of path.isAbsolute(p) ? [''] : bases) {
    if (NETWORK.test(base) || (base && !path.isAbsolute(base))) continue;
    const full = path.resolve(base, p);
    try { return { path: full, dir: fs.statSync(full).isDirectory() }; } catch {}
  }
  return null;
}

/** One result per path, in their order. */
function resolvePaths({ paths, bases }) {
  const from = (Array.isArray(bases) ? bases : []).filter(b => typeof b === 'string' && b);
  return { found: (Array.isArray(paths) ? paths : []).slice(0, 50).map(p => resolvePath(p, from)) };
}

module.exports = { resolvePath, resolvePaths };
