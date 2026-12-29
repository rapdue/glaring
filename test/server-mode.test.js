// A real server started with GLARING_PUBLIC_URL: nothing answers without a login.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');
const { fakePasskey } = require('./fake-passkey');

const SERVER = path.join(__dirname, '..', 'server.js');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'hearth-server-mode-'));
let child, port, origin, env;

const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

before(async () => {
  port = await freePort();
  origin = `http://localhost:${port}`;
  env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', GLARING_PUBLIC_URL: origin, GLARING_DATA: data, GLARING_ID: 'server-mode-test' };
  child = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', d => { if (String(d).includes('Glaring: http')) resolve(); });
    child.once('exit', code => reject(new Error('server ended: ' + code)));
  });
});

after(async () => {
  const gone = new Promise(r => child.once('exit', r));
  child.kill();
  await gone;
  fs.rmSync(data, { recursive: true, force: true });
});

const get = (url, headers = {}) => fetch(`http://127.0.0.1:${port}${url}`, { headers, redirect: 'manual' });
const post = (url, body = {}, headers = {}) => fetch(`http://127.0.0.1:${port}${url}`, {
  method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', 'x-gv': '1', origin, ...headers }, body: JSON.stringify(body),
});
const cookieOf = res => String(res.headers.get('set-cookie') || '').split(';')[0];
const setupLink = () => execFileSync(process.execPath, [SERVER, 'setup-link'], { env, encoding: 'utf8' }).match(/\/setup#([\w-]+)/)[1];

async function enrol(key = fakePasskey()) {
  const setup = setupLink();
  const { ceremony, options } = await (await post('/auth/register/options', { setup })).json();
  const res = await post('/auth/register', { ceremony, response: key.create(options, origin), name: 'Test' });
  assert.equal(res.status, 200);
  return { key, cookie: cookieOf(res), header: res.headers.get('set-cookie') };
}

async function login(key) {
  const { ceremony, options } = await (await post('/auth/login/options')).json();
  return post('/auth/login', { ceremony, response: key.get(options, origin) });
}

const socket = (cookie, headers = {}) => new Promise(resolve => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/pty?id=t1&cols=80&rows=24`, { headers: { origin, ...(cookie ? { cookie } : {}), ...headers } });
  ws.once('message', () => resolve(ws));
  ws.once('error', () => resolve(null));
});

test('without a login every API route answers 401', async () => {
  const names = [...fs.readFileSync(SERVER, 'utf8').matchAll(/^ {2}async (\w+)\(/gm)].map(m => m[1]);
  assert.ok(names.length > 20, 'the routes were found');
  for (const name of [...names, 'exec', 'nothing']) {
    assert.equal((await get('/api/' + name)).status, 401, name);
    assert.equal((await post('/api/' + name)).status, 401, name);
  }
});

test('without a login pages lead to the login page and no terminal opens', async () => {
  for (const url of ['/', '/settings', '/git']) {
    const res = await get(url);
    assert.equal(res.status, 302, url);
    assert.equal(res.headers.get('location'), '/login');
  }
  for (const url of ['/login', '/setup']) assert.notEqual((await get(url)).status, 302, url);
  assert.equal(await socket(''), null);
  assert.equal(await socket('hearth_s=guessed'), null);
});

test('hooks and MCP need their token and are not reachable through a proxy', async () => {
  for (const url of ['/api/agentstate?tab=x', '/api/mcp']) {
    assert.equal((await post(url)).status, 403, url);
    assert.equal((await post(url, {}, { 'x-forwarded-for': '203.0.113.5' })).status, 403, url);
  }
});

test('registering and logging in open the server; logging out closes it and its terminals', async () => {
  assert.equal((await post('/auth/register/options')).status, 403);
  const { key, cookie, header } = await enrol();
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Strict/);

  const settings = await get('/api/settings', { cookie });
  assert.equal(settings.status, 200);
  assert.equal((await settings.json()).env.remote, true);

  const second = cookieOf(await login(key));
  assert.equal((await get('/api/settings', { cookie: second })).status, 200);

  const ws = await socket(second);
  assert.ok(ws, 'a terminal opens with a login');
  const closed = new Promise(r => ws.once('close', r));
  assert.equal((await post('/auth/logout', {}, { cookie: second })).status, 200);
  await closed;
  assert.equal((await get('/api/settings', { cookie: second })).status, 401);
  assert.equal((await get('/api/settings', { cookie })).status, 200);
});

test('a removed device loses its access at once', async () => {
  const a = await enrol(), b = await enrol();
  const list = await (await get('/auth/devices', { cookie: a.cookie })).json();
  const other = list.sessions.find(s => s.passkey === b.key.id);
  assert.ok(list.sessions.some(s => s.current));
  // Listed by the browser, not by the name of the passkey.
  assert.equal(other.label, 'node');
  assert.equal(list.passkeys.find(p => p.id === b.key.id).name, 'Test');
  const ws = await socket(b.cookie);
  const closed = new Promise(r => ws.once('close', r));
  assert.equal((await post('/auth/devices/remove', { session: other.id }, { cookie: a.cookie })).status, 200);
  await closed;
  assert.equal((await get('/api/settings', { cookie: b.cookie })).status, 401);
  assert.equal((await post('/auth/devices/remove', { passkey: b.key.id }, { cookie: a.cookie })).status, 200);
  assert.equal((await login(b.key)).status, 401);
  assert.equal((await get('/auth/devices')).status, 401);
});

test('phone access: off by default, paired only by a logged-in user, unpaired when a login is removed', async () => {
  const a = await enrol();
  const act = async action => (await post('/api/mobileact', { action }, { cookie: a.cookie })).json();
  assert.equal((await post('/api/mobileact', { action: 'on' })).status, 401);
  assert.equal((await get('/m/')).status, 404);
  assert.equal((await get('/m/tabs')).status, 404);

  await act('on');
  assert.equal((await get('/m/')).status, 200);
  assert.equal((await get('/m/tabs')).status, 401);
  // The paths under /m/ lead nowhere else.
  for (const url of ['/m/api/settings', '/m/ws/pty', '/m/auth/devices']) assert.equal((await get(url)).status, 401, url);
  assert.equal((await get('/m/../api/settings')).status, 401);
  const { code } = await act('pair');
  const { token } = await (await post('/m/pair', { code })).json();
  const phone = { authorization: 'Bearer ' + token };
  assert.equal((await get('/m/tabs', phone)).status, 200);
  // The phone's token is no login.
  assert.equal((await get('/api/settings', phone)).status, 401);

  const b = await enrol();
  assert.equal((await post('/auth/devices/remove', { passkey: b.key.id }, { cookie: a.cookie })).status, 200);
  assert.equal((await get('/m/tabs', phone)).status, 401);
  await act('off');
});

test('other origins are refused, also sibling subdomains and other ports', async () => {
  const { cookie } = await enrol();
  for (const bad of ['https://evil.example.ch', `http://localhost:${port + 1}`]) {
    assert.equal((await post('/api/savesettings', { set: {} }, { cookie, origin: bad })).status, 403, bad);
    assert.equal(await socket(cookie, { origin: bad }), null, bad);
  }
  assert.equal((await post('/auth/login/options', {}, { 'x-gv': '' })).status, 403);
});

test('what only makes sense on a desktop is switched off', async () => {
  const { cookie } = await enrol();
  for (const name of ['reveal', 'openeditor', 'runfile', 'browseraccess', 'appupdateact'])
    assert.equal((await post('/api/' + name, { path: data, on: true }, { cookie })).status, 403, name);
});

test('repeated attempts are slowed down', async () => {
  const from = { 'x-forwarded-for': '198.51.100.7' };
  let status = 0;
  for (let i = 0; i < 80 && status !== 429; i++) status = (await post('/auth/login', { ceremony: 'x' }, from)).status;
  assert.equal(status, 429);
});
