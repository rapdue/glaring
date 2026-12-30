const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { upload } = require('../upload');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gl-upload-'));
const send = (q, text) => upload({ id: 'abcdefgh', offset: 0, last: '1', ...q }, Readable.from([Buffer.from(text)]));

test('a file in parts arrives whole, and only under its name once complete', async () => {
  const dir = tmp();
  await send({ dir, name: 'a.txt', last: '' }, 'hello ');
  assert.ok(!fs.existsSync(path.join(dir, 'a.txt')));
  const r = await send({ dir, name: 'a.txt', offset: 6 }, 'world');
  assert.equal(fs.readFileSync(r.path, 'utf8'), 'hello world');
  assert.deepEqual(fs.readdirSync(dir), ['a.txt']);
});

test('an existing file is not overwritten', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'a.txt'), 'old');
  const r = await send({ dir, name: 'a.txt' }, 'new');
  assert.equal(path.basename(r.path), 'a (2).txt');
  assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'old');
});

test('a name with a path and a missing part are refused', async () => {
  const dir = tmp();
  await assert.rejects(send({ dir, name: '../a.txt' }, 'x'), /Not a file name/);
  await assert.rejects(send({ dir, name: 'a.txt', offset: 5 }, 'x'));
  assert.deepEqual(fs.readdirSync(dir), []);
});
