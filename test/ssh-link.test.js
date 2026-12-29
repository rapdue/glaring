// SSH machines (ssh-link.js, remote-link.js): what reaches ssh, and pairing against a real server
// with a passkey login, where only ssh itself is stood in for.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { createSsh, parseTarget, sshArgs, failure, bundle, SshError, scripts } = require('../ssh-link');
const { createRemoteLink } = require('../remote-link');
const { createAuth } = require('../auth');
const { openStore } = require('../store');

const root = path.join(__dirname, '..');
const SERVER = path.join(root, 'server.js');
const VERSION = require('../package.json').version;
const tmp = name => fs.mkdtempSync(path.join(os.tmpdir(), `hearth-ssh-${name}-`));
const dirs = [];
const dir = name => { const d = tmp(name); dirs.push(d); return d; };
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
async function until(fn, what) {
  for (let i = 0; i < 150; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.fail('timed out: ' + what);
}

let server, port, env;
before(async () => {
  port = await freePort();
  env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', GLARING_PUBLIC_URL: `http://localhost:${port}`, GLARING_DATA: dir('target'), GLARING_ID: 'ssh-test' };
  server = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', d => { if (String(d).includes('Glaring: http')) resolve(); });
    server.once('exit', code => reject(new Error('server ended: ' + code)));
  });
});
after(async () => {
  await new Promise(r => { server.once('exit', r); server.kill(); });
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

test('only user@host and names of the ssh config reach ssh', () => {
  for (const ok of ['box', 'me@box', 'me@192.168.1.4', 'a.b_c-d@host.example.ch', 'me@fe80::1']) assert.equal(parseTarget(` ${ok} `), ok);
  for (const bad of ['', '-oProxyCommand=calc', 'me@-host', '-me@host', 'me@host -p 22', 'host;rm -rf /', 'a@b@c', '$(id)@host', 'host\nx', 'ssh://me@host', 'x'.repeat(300)])
    assert.throws(() => parseTarget(bad), { code: 'invalid' }, JSON.stringify(bad));
});

test('ssh never asks, checks host keys strictly and gets the target after "--"', () => {
  const args = sshArgs('me@box', ['bash', '-s'], { config: 'cfg', forward: { local: 5001, remote: 5002 } });
  for (const o of ['BatchMode=yes', 'StrictHostKeyChecking=yes', 'ControlPath=none', 'ExitOnForwardFailure=yes']) assert.ok(args.includes(o), o);
  assert.ok(!args.some(a => /StrictHostKeyChecking=(no|accept)|UserKnownHostsFile/.test(a)));
  assert.equal(args[args.indexOf('-L') + 1], '127.0.0.1:5001:127.0.0.1:5002');
  assert.deepEqual(args.slice(args.indexOf('--')), ['--', 'me@box', 'bash', '-s']);
  assert.throws(() => sshArgs('-oProxyCommand=x', []), SshError);
});

test('why ssh failed', () => {
  const of = text => failure(text).code;
  assert.equal(of('@@@@\n@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @\nHost key verification failed.'), 'hostkey-changed');
  assert.equal(of('No ED25519 host key is known for box and you have requested strict checking.\nHost key verification failed.'), 'hostkey-unknown');
  assert.equal(of('me@box: Permission denied (publickey,password).'), 'auth');
  assert.equal(of('ssh: connect to host box port 22: Connection refused'), 'unreachable');
  assert.equal(of('ssh: Could not resolve hostname box: Name or service not known'), 'unreachable');
  assert.equal(of('bind [127.0.0.1]:5001: Address already in use\nCould not request local forwarding.'), 'forward');
  assert.equal(of('Connection to 10.0.0.2 closed by remote host.'), 'unreachable');
  assert.equal(of('client_loop: send disconnect: Connection reset'), 'unreachable');
  assert.equal(of('Bad owner or permissions on /home/me/.ssh/config'), 'ssh');
});

test('the scripts for the target are valid bash', { skip: process.platform === 'win32' }, () => {
  for (const [name, text] of Object.entries(scripts)) execFileSync('bash', ['-n'], { input: text, encoding: 'utf8' }), assert.ok(name);
});

test('what is installed: the server, the built UI and a package.json, without tests', () => {
  const app = dir('app');
  for (const f of ['server.js', 'mobile/index.html', 'web/build/_app/immutable/chunks/a.js', 'web/build/index.html', 'test/x.test.js', 'README.md']) {
    fs.mkdirSync(path.dirname(path.join(app, f)), { recursive: true });
    fs.writeFileSync(path.join(app, f), f);
  }
  const long = `web/build/_app/${'d'.repeat(60)}/${'f'.repeat(60)}.js`;
  fs.mkdirSync(path.dirname(path.join(app, long)), { recursive: true });
  fs.writeFileSync(path.join(app, long), 'long');
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'glaring', version: '1.2.3', scripts: { x: 'y' }, devDependencies: { electron: '1' }, dependencies: { ws: '1' } }));
  const tar = zlib.gunzipSync(bundle(app));
  const files = {};
  for (let at = 0; tar[at];) {
    const text = (from, len) => tar.toString('utf8', at + from, at + from + len).split('\0')[0];
    const size = parseInt(text(124, 12), 8), prefix = text(345, 155);
    files[(prefix ? prefix + '/' : '') + text(0, 100)] = tar.toString('utf8', at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  assert.deepEqual(Object.keys(files).sort(), ['mobile/index.html', 'package.json', 'server.js', long, 'web/build/_app/immutable/chunks/a.js', 'web/build/index.html'].sort());
  assert.equal(files[long], 'long');
  assert.deepEqual(JSON.parse(files['package.json']), { name: 'glaring', version: '1.2.3', dependencies: { ws: '1' } });
  assert.throws(() => bundle(dir('empty')), { code: 'no-ui' });
});

test('a missing ssh program says so', async () => {
  const ssh = createSsh({ version: VERSION, run: 'glaring-no-such-ssh' });
  await assert.rejects(ssh.ensure('me@box'), { code: 'nossh' });
});

test('a pairing code works once, and not after two minutes', () => {
  let now = 1000;
  const auth = createAuth({ store: openStore(':memory:'), url: 'http://localhost:1', now: () => now });
  const code = auth.createPairCode();
  assert.throws(() => auth.redeemPairCode(code + 'x', 'a'), /Wrong or expired/);
  const { token } = auth.redeemPairCode(code, 'Glaring (test)');
  assert.equal(auth.session(token).paired, true);
  assert.throws(() => auth.redeemPairCode(code, 'a'), /Wrong or expired/);
  const late = auth.createPairCode();
  now += 2 * 60 * 1000 + 1;
  assert.throws(() => auth.redeemPairCode(late, 'a'), /Wrong or expired/);
});

// Stands in for ssh: the "forward" is the server's own port, the code is made by its command line.
function fakeSsh() {
  const fake = {
    calls: [], fail: null, tunnels: [],
    async ensure(target, { upgrade, allowRoot }) {
      fake.calls.push(upgrade ? 'upgrade' : 'ensure');
      if (fake.fail) throw fake.fail;
      if (fake.root && !allowRoot) throw new SshError('root');
      return { mode: 'managed', origin: `http://localhost:${port}`, port, pid: 1 };
    },
    async pairCode() {
      fake.calls.push('code');
      return execFileSync(process.execPath, [SERVER, 'pair-code'], { env, encoding: 'utf8' }).match(/^ {2}([\w-]{43})$/m)[1];
    },
    async tunnel() {
      let end;
      const t = { port, closed: new Promise(r => { end = r; }), close: () => { t.open = false; end(new SshError('closed')); }, open: true, drop: e => { t.open = false; end(e); } };
      fake.tunnels.push(t);
      return t;
    },
    close() {},
  };
  return fake;
}

test('an SSH machine is paired by its own code, reconnects, and goes away', async () => {
  const file = path.join(dir('local'), 'remote.json');
  const ssh = fakeSsh();
  const link = createRemoteLink({ file, version: VERSION, ssh, retry: [50] });
  const one = () => link.status().servers[0];
  const stored = () => JSON.parse(fs.readFileSync(file, 'utf8')).servers[0];
  try {
    assert.throws(() => link.addSsh('-oProxyCommand=x'), /user@host/);
    link.addSsh('me@box');
    await until(() => one().ssh.state === 'up', 'up');
    assert.deepEqual(ssh.calls, ['ensure', 'code']);
    assert.equal(one().paired, true);
    assert.equal(one().serverVersion, VERSION);
    assert.ok(one().port);
    assert.ok(!JSON.stringify(link.status()).includes(stored().token));
    assert.equal(stored().ssh, 'me@box');

    // Through the local proxy, to the server behind the forward.
    const url = `http://127.0.0.1:${one().port}`;
    const cookie = (await fetch(`${url}/?k=${one().key}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
    assert.equal((await (await fetch(url + '/api/settings', { headers: { cookie } })).json()).env.server, 'ssh-test');

    // The same machine again is the same entry, and keeps its token.
    const { token } = stored();
    link.addSsh('me@box');
    await until(() => one().ssh.state === 'up' && ssh.tunnels.length === 2, 'up again');
    assert.equal(link.status().servers.length, 1);
    assert.equal(stored().token, token);
    assert.equal(ssh.tunnels[0].open, false);

    // A dropped connection comes back by itself; while it is down nothing is sent to its port.
    ssh.fail = new SshError('unreachable');
    ssh.tunnels[1].drop(new SshError('closed'));
    await until(() => one().ssh.error === 'unreachable', 'down');
    assert.equal((await fetch(url + '/api/settings', { headers: { cookie } })).status, 502);
    ssh.fail = null;
    await until(() => one().ssh.state === 'up', 'back');

    // A changed host key is not tried again.
    ssh.fail = new SshError('hostkey-changed', 'detail');
    ssh.tunnels.at(-1).drop(new SshError('closed'));
    await until(() => one().ssh.error === 'hostkey-changed', 'refused');
    const calls = ssh.calls.length;
    await new Promise(r => setTimeout(r, 200));
    assert.equal(ssh.calls.length, calls);
    ssh.fail = null;
    link.reconnect(one().id);
    await until(() => one().ssh.state === 'up', 'reconnected');

    // Updating installs anew over SSH, not through the server.
    link.update(one().id);
    await until(() => one().update.state === 'done', 'updated');
    assert.equal(ssh.calls.at(-1), 'upgrade');

    const last = ssh.tunnels.at(-1);
    await link.forget(one().id);
    assert.equal(last.open, false);
    assert.ok(!fs.existsSync(file));
  } finally { link.close(); }
});

test('nothing is installed for root before the user agreed', async () => {
  const file = path.join(dir('local'), 'remote.json');
  const ssh = fakeSsh();
  ssh.root = true;
  const link = createRemoteLink({ file, version: VERSION, ssh, retry: [50] });
  const one = () => link.status().servers[0];
  try {
    link.addSsh('root@box');
    await until(() => one().ssh.error === 'root', 'asked');
    await new Promise(r => setTimeout(r, 200));
    assert.deepEqual(ssh.calls, ['ensure']);
    link.reconnect(one().id);
    await until(() => ssh.calls.length === 2 && one().ssh.error === 'root', 'asked again');
    link.allowRoot(one().id);
    await until(() => one().ssh.state === 'up', 'up');
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).servers[0].root, true);
  } finally { link.close(); }
});

test('after a start the SSH connection is made in the background', async () => {
  const file = path.join(dir('restore'), 'remote.json');
  fs.writeFileSync(file, JSON.stringify({ servers: [{ id: 'a', ssh: 'me@box', url: 'http://localhost' }] }));
  const ssh = fakeSsh();
  const link = createRemoteLink({ file, version: VERSION, ssh });
  try {
    await link.restore();
    await until(() => link.status().servers[0].ssh.state === 'up', 'up');
  } finally { link.close(); }
  assert.equal(ssh.tunnels[0].open, false);
});
