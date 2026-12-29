// The file view's editor: a file is saved only over the version it was read as.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glaring-save-'));
let child, port;

const freePort = () => new Promise(resolve => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
before(async () => {
  port = await freePort();
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', GLARING_DATA: path.join(dir, 'data'), GLARING_ID: 'savefile-test' };
  delete env.GLARING_PUBLIC_URL;
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', d => { if (String(d).includes('Glaring: http')) resolve(); });
    child.once('exit', code => reject(new Error('server ended: ' + code)));
  });
});
after(async () => {
  const gone = new Promise(r => child.once('exit', r));
  child.kill();
  await gone;
  fs.rmSync(dir, { recursive: true, force: true });
});

const read = async p => (await fetch(`http://127.0.0.1:${port}/api/readfile?path=${encodeURIComponent(p)}`)).json();
const save = async body => (await fetch(`http://127.0.0.1:${port}/api/savefile`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gv': '1' }, body: JSON.stringify(body) })).json();

test('saves over the version that was read, and asks when the file has changed', async () => {
  const file = path.join(dir, 'a.txt');
  fs.writeFileSync(file, 'one\r\n');
  const d = await read(file);
  assert.equal(d.editable, true);
  // Large and full of characters of several bytes: they arrive in chunks and must stay whole.
  const text = 'Zürich – grün € 😀\r\n'.repeat(20000);
  const r = await save({ path: file, text, version: d.version });
  assert.equal(fs.readFileSync(file, 'utf8'), text);

  fs.writeFileSync(file, 'changed by an agent');
  assert.deepEqual(await save({ path: file, text: 'mine', version: r.version }), { conflict: true });
  assert.equal(fs.readFileSync(file, 'utf8'), 'changed by an agent');
  await save({ path: file, text: 'mine', version: r.version, force: true });
  assert.equal(fs.readFileSync(file, 'utf8'), 'mine');
});

test('a file that is not UTF-8 is not editable', async () => {
  const file = path.join(dir, 'latin1.txt');
  fs.writeFileSync(file, Buffer.from([0x5a, 0xfc, 0x72]));
  assert.equal((await read(file)).editable, false);
});

test('saving needs the header a foreign page cannot send', async () => {
  const r = await fetch(`http://127.0.0.1:${port}/api/savefile`, { method: 'POST', body: '{}' });
  assert.equal(r.status, 403);
});
