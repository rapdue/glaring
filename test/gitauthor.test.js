// The git view's author: the repository's own name and email, or inherited ones.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glaring-author-'));
let child, port;

const freePort = () => new Promise(resolve => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
before(async () => {
  port = await freePort();
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', GLARING_DATA: path.join(dir, 'data'), GLARING_ID: 'gitauthor-test' };
  delete env.GLARING_PUBLIC_URL;
  fs.writeFileSync(path.join(dir, 'gitconfig'), '[user]\n\tname = Global Name\n\temail = global@example.com\n');
  env.GIT_CONFIG_GLOBAL = path.join(dir, 'gitconfig');
  env.GIT_CONFIG_NOSYSTEM = '1';
  execFileSync('git', ['init', '-q', path.join(dir, 'repo')]);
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

const repo = path.join(dir, 'repo');
const get = async () => (await fetch(`http://127.0.0.1:${port}/api/gitauthor?repo=${encodeURIComponent(repo)}`)).json();
const set = async (name, email) => (await fetch(`http://127.0.0.1:${port}/api/setgitauthor`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gv': '1' }, body: JSON.stringify({ repo, name, email }) })).json();

test('says where name and email come from, sets them for the repository and inherits again', async () => {
  const inherited = { name: { value: 'Global Name', own: false, inherited: 'Global Name' }, email: { value: 'global@example.com', own: false, inherited: 'global@example.com' } };
  assert.deepEqual(await get(), inherited);

  await set('', 'repo@example.com');
  assert.deepEqual(await get(), { name: inherited.name, email: { value: 'repo@example.com', own: true, inherited: 'global@example.com' } });

  await set('', '');
  assert.deepEqual(await get(), inherited);
  // Nothing to remove is no error.
  assert.deepEqual(await set('', ''), { ok: true });

  fs.writeFileSync(path.join(dir, 'gitconfig'), '');
  assert.deepEqual(await get(), { name: { value: '', own: false, inherited: '' }, email: { value: '', own: false, inherited: '' } });
});
