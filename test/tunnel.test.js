// A local server with the tunnel switched on: its second listener answers the public host name only
// behind a passkey login, and cloudflared gets the token out of sight of the command line.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { fakePasskey } = require('./fake-passkey');
const { createTunnel, findCloudflared } = require('../tunnel');

const SERVER = path.join(__dirname, '..', 'server.js');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'hearth-tunnel-'));
const HOST = 'pc.example.ch', ORIGIN = 'https://' + HOST;
const TOKEN = 'eyJ' + 'a'.repeat(40);
let child, port, tunnelPort;

const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

before(async () => {
  port = await freePort();
  tunnelPort = await freePort();
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', GLARING_DATA: data, GLARING_ID: 'tunnel-test', GLARING_CLOUDFLARED: path.join(data, 'none') };
  delete env.GLARING_PUBLIC_URL;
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

// fetch() does not let the Host header be set.
function ask(to, url, { method = 'GET', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: to, path: url, method, headers: { ...(method === 'POST' ? { 'content-type': 'application/json', 'x-gv': '1' } : {}), ...headers } }, res => {
      let text = '';
      res.on('data', d => (text += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, json: () => JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
const local = body => ask(port, '/api/tunnelact', { method: 'POST', body }).then(r => r.json());
const through = (url, o = {}) => ask(tunnelPort, url, { ...o, headers: { host: HOST, ...(o.method === 'POST' ? { origin: ORIGIN } : {}), ...o.headers } });

test('needs a host name and a token', async () => {
  assert.match((await local({ action: 'on' })).error, /first/);
  assert.match((await local({ action: 'save', hostname: 'not a host' })).error, /host name/);
  assert.match((await local({ action: 'save', token: 'secret' })).error, /token/);
});

test('through the tunnel everything needs a passkey; the local window does not', async () => {
  const saved = await local({ action: 'save', hostname: `https://${HOST}/`, token: `cloudflared service install ${TOKEN}`, port: tunnelPort });
  assert.equal(saved.hostname, HOST);
  assert.equal(saved.hasToken, true);
  assert.ok(!JSON.stringify(saved).includes(TOKEN), 'the token stays on this computer');
  const on = await local({ action: 'on' });
  assert.equal(on.installed, false);

  for (const url of ['/api/settings', '/api/tunnel', '/api/exec']) assert.equal((await through(url)).status, 401, url);
  assert.equal((await through('/')).headers.location, '/login');
  // Also for someone who names the listener by its local address.
  assert.equal((await ask(tunnelPort, '/api/settings')).status, 401);
  assert.equal((await ask(port, '/api/settings')).status, 200);

  // A revoked link registers nothing.
  const old = (await local({ action: 'link' })).link.split('#')[1];
  await local({ action: 'revoke' });
  assert.equal((await through('/auth/register/options', { method: 'POST', body: { setup: old } })).status, 403);
  const { link } = await local({ action: 'link' });
  const setup = link.match(new RegExp(`^${ORIGIN}/setup#([\\w-]+)$`))[1];
  const key = fakePasskey();
  const { ceremony, options } = (await through('/auth/register/options', { method: 'POST', body: { setup } })).json();
  const registered = await through('/auth/register', { method: 'POST', body: { ceremony, response: key.create(options, ORIGIN), name: 'Test' } });
  assert.equal(registered.status, 200);
  const cookie = registered.headers['set-cookie'][0].split(';')[0];
  assert.match(cookie, /^__Host-/);

  const settings = (await through('/api/settings', { headers: { cookie } })).json();
  assert.equal(settings.env.remote, true);
  assert.equal(settings.env.tunnel, true);
  // What opens or reconfigures the computer itself stays on the computer.
  for (const url of ['/api/tunnel', '/api/mobile', '/api/browseraccess']) assert.equal((await through(url, { headers: { cookie } })).status, 403, url);

  // The phone app: /m/ with its pairing instead of the passkey, only while phone access is on.
  const phone = body => ask(port, '/api/mobileact', { method: 'POST', body }).then(r => r.json());
  assert.equal((await through('/m/')).status, 404);
  assert.equal((await phone({ action: 'on', port: await freePort() })).on, true);
  assert.equal((await through('/m/')).status, 200);
  assert.equal((await ask(port, '/api/mobile')).json().tunnel, HOST);
  assert.equal((await through('/m/tabs')).status, 401);
  const { code } = await phone({ action: 'pair' });
  const { token } = (await through('/m/pair', { method: 'POST', body: { code } })).json();
  const tabs = () => through('/m/tabs', { headers: { authorization: 'Bearer ' + token } });
  assert.equal((await tabs()).status, 200);
  // The pairing opens nothing but /m/.
  assert.equal((await through('/api/settings', { headers: { authorization: 'Bearer ' + token } })).status, 401);
  await phone({ action: 'off' });
  assert.equal((await tabs()).status, 404);

  assert.equal((await local({ action: 'forget' })).passkeys, 0);
  assert.equal((await through('/api/settings', { headers: { cookie } })).status, 401);
  await local({ action: 'off' });
  await assert.rejects(through('/api/settings'), /ECONNREFUSED/);
});

test('cloudflared runs while the tunnel is on, with the token in its environment', async () => {
  const calls = [];
  const spawnFake = (bin, args, options) => {
    const c = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), killed: false, kill() { this.killed = true; } });
    calls.push({ bin, args, options, c });
    return c;
  };
  const tunnel = createTunnel({
    file: path.join(data, 'unit', 'tunnel.json'), store: () => ({ auth: { passkeys: () => [] } }),
    serve: async () => ({ closeAll: async () => {} }), find: () => 'cloudflared', spawn: spawnFake,
  });
  await tunnel.configure({ hostname: HOST, token: TOKEN });
  assert.equal(calls.length, 0);
  await tunnel.set(true);
  const { args, options, c } = calls[0];
  assert.ok(!args.join(' ').includes(TOKEN));
  assert.equal(options.env.TUNNEL_TOKEN, TOKEN);
  c.stderr.emit('data', 'INF Registered tunnel connection connIndex=0\n');
  assert.equal(tunnel.status().connected, true);
  c.stderr.emit('data', `ERR failed with ${TOKEN}\n`);
  c.emit('exit', 1);
  assert.equal(tunnel.status().running, false);
  assert.ok(!tunnel.status().error.includes(TOKEN));
  await tunnel.set(false);
});

test('cloudflared is found on the PATH and in its Windows folder', () => {
  const only = file => f => f === file;
  assert.equal(findCloudflared({ env: { PATH: '/a:/b' }, platform: 'linux', exists: only('/b/cloudflared') }), '/b/cloudflared');
  const win = 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe';
  assert.equal(findCloudflared({ env: { 'ProgramFiles(x86)': 'C:\\Program Files (x86)' }, platform: 'win32', exists: only(win) }), win);
  assert.equal(findCloudflared({ env: { PATH: '/a' }, platform: 'linux', exists: () => false }), '');
});
