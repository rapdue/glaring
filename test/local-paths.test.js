const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolvePath, resolvePaths } = require('../local-paths');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearth-paths-'));
fs.mkdirSync(path.join(dir, 'src'));
fs.writeFileSync(path.join(dir, 'src', 'a.js'), '');

test('absolute and relative paths that exist are found', () => {
  const file = path.join(dir, 'src', 'a.js');
  assert.deepEqual(resolvePath(file, []), { path: file, dir: false });
  assert.deepEqual(resolvePath('src/a.js', [path.join(dir, 'gone'), dir]), { path: file, dir: false });
  assert.deepEqual(resolvePath('src', [dir]), { path: path.join(dir, 'src'), dir: true });
});

test('what does not exist, and network paths, are not', () => {
  assert.equal(resolvePath('src/b.js', [dir]), null);
  assert.equal(resolvePath('a.js', []), null);
  assert.equal(resolvePath('\\\\host\\share\\x.txt', [dir]), null);
  assert.equal(resolvePath('//host/share/x.txt', [dir]), null);
  assert.equal(resolvePath('x.txt', ['\\\\host\\share']), null);
  assert.deepEqual(resolvePaths({ paths: ['src', 'nope'], bases: [dir] }).found.map(Boolean), [true, false]);
});
