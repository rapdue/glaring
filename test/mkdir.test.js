// The folder picker's new folder.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glaring-mkdir-'));
let child, port;

const freePort = () => new Promise(resolve => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
before(async () => {
  port = await freePort();
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', GLARING_DATA: path.join(dir, 'data'), GLARING_ID: 'mkdir-test' };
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

const mkdir = async body => (await fetch(`http://127.0.0.1:${port}/api/mkdir`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gv': '1' }, body: JSON.stringify(body) })).json();

test('creates one folder inside the given one', async () => {
  const made = await mkdir({ path: dir, name: ' new ' });
  assert.equal(made.path, path.join(dir, 'new'));
  assert.ok(fs.statSync(made.path).isDirectory());
  assert.match((await mkdir({ path: dir, name: 'new' })).error, /Already exists/);
  for (const name of ['', '..', 'a/b', '..\\up']) assert.match((await mkdir({ path: dir, name })).error, /Not a folder name/, name);
});

test('creating needs the header a foreign page cannot send', async () => {
  const r = await fetch(`http://127.0.0.1:${port}/api/mkdir`, { method: 'POST', body: '{}' });
  assert.equal(r.status, 403);
});
