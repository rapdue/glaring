// Real servers: two remote ones with a passkey login, and a local Glaring that pairs with them.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');
const { fakePasskey } = require('./fake-passkey');
const { createRemoteLink } = require('../remote-link');

const SERVER = path.join(__dirname, '..', 'server.js');
const VERSION = require('../package.json').version;
const dirs = ['remote', 'local', 'second'].map(n => fs.mkdtempSync(path.join(os.tmpdir(), `hearth-link-${n}-`)));
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const children = [];
let remote, second, local, cookie, env;

async function start(data, id, extra) {
  const port = await freePort();
  const e = { ...process.env, PORT: String(port), HOST: '127.0.0.1', GLARING_DATA: data, GLARING_ID: id, ...extra(port) };
  for (const k of ['GLARING_PUBLIC_URL', 'GLARING_HOSTS']) if (!(k in extra(port))) delete e[k];
  const child = spawn(process.execPath, [SERVER], { env: e, stdio: ['ignore', 'pipe', 'inherit'] });
  children.push(child);
  await new Promise((resolve, reject) => {
    child.stdout.on('data', d => { if (String(d).includes('Glaring: http')) resolve(); });
    child.once('exit', code => reject(new Error('server ended: ' + code)));
  });
  return { port, url: `http://localhost:${port}`, env: e };
}

const post = (server, route, body = {}, headers = {}) => fetch(server.url + route, {
  method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', 'x-gv': '1', ...headers }, body: JSON.stringify(body),
});
const state = async () => (await fetch(local.url + '/api/remote?refresh=1')).json();
// The state of one paired server (the first, when no address is given), with what is said of all.
const status = async url => {
  const all = await state();
  return { paired: false, ...all, ...all.servers.find(s => !url || s.url === url) };
};
const saved = () => JSON.parse(fs.readFileSync(path.join(dirs[1], 'remote.json'), 'utf8')).servers;
const act = async body => (await post(local, '/api/remoteact', body)).json();
const idOf = async url => (await status(url)).id;
/** A passkey on the server, and the cookie of its login. */
async function register(server) {
  const setup = execFileSync(process.execPath, [SERVER, 'setup-link'], { env: server.env, encoding: 'utf8' }).match(/\/setup#([\w-]+)/)[1];
  const key = fakePasskey();
  const { ceremony, options } = await (await post(server, '/auth/register/options', { setup })).json();
  const res = await post(server, '/auth/register', { ceremony, response: key.create(options, server.url), name: 'Test' });
  return res.headers.get('set-cookie').split(';')[0];
}
async function pairWith(server, login) {
  const { pairing } = await act({ action: 'pair', url: server.url });
  await post(server, '/auth/pair/approve', { code: pairing.code }, { cookie: login });
  return until(async () => { const v = await status(server.url); return v.paired && v.port && v; }, 'paired');
}
async function until(fn, what) {
  for (let i = 0; i < 100; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.fail('timed out: ' + what);
}

before(async () => {
  // A stand-in for the `hearth` command of an installed server: it ends the server, as the restart does.
  const bin = path.join(dirs[0], 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'hearth'), '#!/bin/sh\necho "$@"\necho Restarting\nsleep 0.3\nkill $PPID\n', { mode: 0o755 });
  fs.writeFileSync(path.join(dirs[0], '.profile'), `PATH="${bin}:$PATH"\n`);
  remote = await start(dirs[0], 'link-remote', port => ({ GLARING_PUBLIC_URL: `http://localhost:${port}`, HOME: dirs[0], SHELL: '/bin/sh' }));
  local = await start(dirs[1], 'link-local', () => ({}));
  env = remote.env;
  cookie = await register(remote);
});

after(async () => {
  await Promise.all(children.map(c => new Promise(r => { c.once('exit', r); c.kill(); })));
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

test('pairing needs the code entered by somebody who is logged in', async () => {
  const started = await act({ action: 'pair', url: remote.url });
  assert.match(started.pairing.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal(started.pairing.url, remote.url + '/pair');
  assert.equal((await post(remote, '/auth/pair/approve', { code: started.pairing.code })).status, 401);
  assert.equal((await post(remote, '/auth/pair/approve', { code: 'AAAA-AAAA' }, { cookie })).status, 400);
  assert.equal((await status()).paired, false);
  const ok = await (await post(remote, '/auth/pair/approve', { code: started.pairing.code.toLowerCase() }, { cookie })).json();
  assert.equal(ok.name, `Glaring (${os.hostname()})`);
  const s = await until(async () => { const v = await status(); return v.paired && v.serverVersion && v; }, 'paired');
  assert.equal(s.serverVersion, VERSION);
  assert.equal(s.behind, '');
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dirs[1], 'remote.json')).mode & 0o077, 0);
  // The token stays in the file: the UI never gets it.
  assert.ok(!JSON.stringify(s).includes(saved()[0].token));
});

const proxy = async server => {
  const s = await status(server?.url);
  const url = `http://127.0.0.1:${s.port}`;
  const first = await fetch(`${url}/?k=${s.key}`, { redirect: 'manual' });
  assert.equal(first.status, 302);
  assert.equal(first.headers.get('location'), '/');
  return { ...s, url, host: `127.0.0.1:${s.port}`, cookie: first.headers.get('set-cookie').split(';')[0] };
};
const socket = (url, headers) => new Promise(resolve => {
  const ws = new WebSocket(url, { headers });
  ws.once('message', m => resolve({ ws, first: JSON.parse(m) }));
  ws.once('error', () => resolve(null));
});

test('the proxy shows the server to a browser with its key only', async () => {
  const p = await proxy();
  assert.equal((await fetch(p.url + '/api/settings')).status, 403);
  assert.equal((await fetch(p.url + '/?k=wrong', { redirect: 'manual' })).status, 403);
  const res = await fetch(p.url + '/api/settings', { headers: { cookie: p.cookie } });
  assert.equal((await res.json()).env.server, 'link-remote');
  assert.equal(res.headers.get('x-frame-options'), null);
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors/);
  assert.equal((await post({ url: p.url }, '/api/savetabs', {}, { cookie: p.cookie, origin: 'http://evil.example' })).status, 403);
  assert.equal((await post({ url: p.url }, '/api/savetabs', {}, { cookie: p.cookie, origin: p.url })).status, 200);
});

test('terminals of the server work through the proxy', async () => {
  const p = await proxy();
  assert.equal(await socket(`ws://${p.host}/ws/pty?id=t1&cols=80&rows=24`, { origin: p.url }), null);
  const t = await socket(`ws://${p.host}/ws/pty?id=t1&cols=80&rows=24`, { origin: p.url, cookie: p.cookie });
  assert.equal(t.first.type, 'init');
  let out = '';
  t.ws.on('message', m => { const j = JSON.parse(m); if (j.type === 'data') out += j.data; });
  t.ws.send(JSON.stringify({ type: 'input', data: 'echo link-$((40+2))\r' }));
  await until(() => out.includes('link-42'), 'output');
  t.ws.close();
});

test('the server’s page on the other port does not reach the local terminals', async () => {
  const p = await proxy();
  assert.equal((await fetch(local.url + '/api/settings', { headers: { origin: p.url } })).status, 403);
  assert.equal(await socket(`ws://127.0.0.1:${local.port}/ws/pty?id=x&cols=80&rows=24`, { origin: p.url }), null);
  assert.equal((await fetch(local.url + '/')).headers.get('x-frame-options'), 'SAMEORIGIN');
});

test('a page of another port cannot use the proxy’s cookie', async () => {
  const p = await proxy();
  const get = headers => fetch(p.url + '/api/settings', { headers: { cookie: p.cookie, ...headers } });
  assert.equal((await get({ 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'no-cors' })).status, 403);
  assert.equal((await get({ 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' })).status, 200);
});

test('a second server gets a port, key and token of its own, and is removed alone', async () => {
  second = await start(dirs[2], 'link-second', port => ({ GLARING_PUBLIC_URL: `http://localhost:${port}` }));
  const login = await register(second);
  await pairWith(second, login);
  const { servers } = await state();
  assert.deepEqual(servers.map(s => s.url), [remote.url, second.url]);
  for (const k of ['id', 'port', 'key']) assert.notEqual(servers[0][k], servers[1][k], k);
  const a = await proxy(remote), b = await proxy(second);
  const server = async (p, cookie) => (await fetch(p.url + '/api/settings', { headers: { cookie } })).json().then(j => j.env.server, () => 'refused');
  assert.equal(await server(a, a.cookie), 'link-remote');
  assert.equal(await server(b, b.cookie), 'link-second');
  assert.equal(await server(b, a.cookie), 'refused');

  // Pairing it again keeps its place and port, and ends the login it replaces.
  const before = saved()[1];
  const { pairing } = await act({ action: 'pair', url: second.url });
  await post(second, '/auth/pair/approve', { code: pairing.code }, { cookie: login });
  await until(() => saved()[1].token !== before.token, 'paired anew');
  assert.equal(saved().length, 2);
  assert.equal(saved()[1].id, before.id);
  assert.equal(saved()[1].port, before.port);
  const logins = async () => (await (await fetch(second.url + '/auth/devices', { headers: { cookie: login } })).json()).sessions.filter(s => s.paired).length;
  await until(async () => (await logins()) === 1, 'old login removed');

  const left = await act({ action: 'forget', id: before.id });
  assert.deepEqual(left.servers.map(s => s.url), [remote.url]);
  assert.equal(await logins(), 0);
  assert.equal((await fetch(a.url + '/api/settings', { headers: { cookie: a.cookie } })).status, 200);
});

test('a pairing file from before several servers keeps its token, port and key', async () => {
  const file = path.join(dirs[1], 'old-remote.json');
  const stored = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const restored = async old => {
    fs.writeFileSync(file, JSON.stringify(old));
    const link = createRemoteLink({ file, version: VERSION });
    try {
      await link.restore();
      return link.status().servers;
    } finally { link.close(); }
  };
  // Its server is not there: everything is kept.
  const old = { url: `http://localhost:${await freePort()}`, token: 'token', key: 'key', port: await freePort() };
  const [s] = await restored(old);
  assert.deepEqual({ id: s.id, url: s.url, port: s.port, key: s.key, paired: s.paired }, { id: '1', url: old.url, port: old.port, key: old.key, paired: true });
  assert.deepEqual(stored().servers, [{ id: '1', ...old }]);
  // The server refuses the made-up token: the entry stays, as expired.
  await restored({ ...old, url: remote.url });
  assert.deepEqual(stored().servers, [{ id: '1', url: remote.url, port: old.port, expired: true }]);
  // An expired pairing from before is kept too.
  assert.deepEqual((await restored({ url: remote.url, port: old.port, expired: true })).map(x => [x.id, x.expired]), [['1', true]]);
});

test('a paired Glaring cannot change who may log in, and can be removed', async () => {
  const p = await proxy();
  const via = { cookie: p.cookie, origin: p.url };
  for (const route of ['/auth/register/options', '/auth/devices/remove', '/auth/pair/approve'])
    assert.equal((await post({ url: p.url }, route, {}, via)).status, 403, route);
  const devices = await (await fetch(remote.url + '/auth/devices', { headers: { cookie } })).json();
  const paired = devices.sessions.filter(s => s.paired);
  assert.equal(paired.length, 1);

  // Removed on the server: the next look notices.
  await post(remote, '/auth/devices/remove', { session: paired[0].id }, { cookie });
  const s = await until(async () => { const v = await status(); return v.expired && v; }, 'expired');
  assert.equal(s.paired, false);
  assert.equal(s.port, 0);
  assert.equal(s.url, remote.url);
});

test('forgetting the server logs the paired Glaring out there', async () => {
  await pairWith(remote, cookie);
  assert.deepEqual((await act({ action: 'forget', id: await idOf(remote.url) })).servers, []);
  const devices = await (await fetch(remote.url + '/auth/devices', { headers: { cookie } })).json();
  assert.equal(devices.sessions.filter(s => s.paired).length, 0);
  assert.ok(!fs.existsSync(path.join(dirs[1], 'remote.json')));
});

// Last: it ends the remote server.
test('updating the server runs `glaring update` with this version there', { skip: process.platform === 'win32' }, async () => {
  const { id } = await pairWith(remote, cookie);
  assert.equal((await act({ action: 'update', id })).servers[0].update.state, 'running');
  const s = await until(async () => { const v = await status(); return v.update.state !== 'running' && v; }, 'updated');
  assert.equal(s.update.state, 'done', s.update.log);
  assert.match(s.update.log, new RegExp(`update --ref v${VERSION.replaceAll('.', '\\.')}`));
});
