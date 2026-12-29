const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createMobile, hostOk, lanAddresses } = require('../mobile');
const { createMirror, reflow } = require('../screen-text');
const { createPtySessions } = require('../pty-sessions');

async function setup(t, { now = Date.now } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearth-mobile-'));
  const written = [];
  let output;
  const spawn = () => ({ onData: f => { output = f; }, onExit() {}, write: d => written.push(d), resize() {}, kill() {} });
  const sessions = createPtySessions({ spawn, createMirror, exists: () => true });
  sessions.attach({ id: 't1', cwd: dir, shell: 'cmd', cols: 80, rows: 24 }, { init() {}, data() {}, exit() {} });
  const tabs = [{ id: 't1', cwd: 'C:\\work\\app', shell: 'claude', title: 'Fix bug' }, { id: 't2', cwd: '/home/u/other', shell: 'bash', title: 'b' }];
  const mobile = createMobile({ file: path.join(dir, 'mobile.json'), tabs: () => tabs, sessions, now, host: '127.0.0.1' });
  // Port 0 would be read as "the saved one": take a free one first.
  const free = await new Promise(r => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  await mobile.set(true, free);
  t.after(async () => { await mobile.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const call = async (url, body, token) => {
    const r = await fetch(`http://127.0.0.1:${free}${url}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: token ? { authorization: 'Bearer ' + token } : {} });
    return { status: r.status, body: await r.json() };
  };
  const paired = async () => (await call('/pair', { code: mobile.startPairing().code })).body.token;
  return { mobile, call, paired, written, output: d => output(d), dir, port: free };
}

test('nothing without pairing', async t => {
  const { call } = await setup(t);
  for (const [url, body] of [['/tabs'], ['/screen?id=t1'], ['/send', { id: 't1', text: 'x' }], ['/key', { id: 't1', key: 'enter' }]])
    assert.equal((await call(url, body)).status, 401, url);
  assert.equal((await call('/tabs', null, 'wrong')).status, 401);
});

test('a code works once, not after it expired or after five wrong tries', async t => {
  let time = 1000;
  const { mobile, call } = await setup(t, { now: () => time });
  let { code } = mobile.startPairing();
  assert.equal((await call('/pair', { code })).status, 200);
  assert.equal((await call('/pair', { code })).status, 403);

  ({ code } = mobile.startPairing());
  time += 5 * 60 * 1000;
  assert.equal((await call('/pair', { code })).status, 403);

  ({ code } = mobile.startPairing());
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await call('/pair', { code: wrong });
  assert.equal((await call('/pair', { code })).status, 403);
});

test('unpairing ends the access, the token is not stored', async t => {
  const { mobile, call, paired, dir } = await setup(t);
  const token = await paired();
  assert.equal((await call('/tabs', null, token)).status, 200);
  assert.ok(!fs.readFileSync(path.join(dir, 'mobile.json'), 'utf8').includes(token));
  mobile.forget();
  assert.equal((await call('/tabs', null, token)).status, 401);
});

test('lists, reads and types', async t => {
  const { call, paired, written, output } = await setup(t);
  const token = await paired();
  const { tabs } = (await call('/tabs', null, token)).body;
  assert.deepEqual(tabs.map(x => [x.id, x.folder, x.running]), [['t1', 'app', true], ['t2', 'other', false]]);

  output('hello\r\n');
  const first = (await call('/screen?id=t1', null, token)).body;
  assert.equal(first.text, 'hello');
  assert.equal((await call('/screen?id=t1&rev=' + first.rev, null, token)).body.text, undefined);
  output('more\x1b[?2004h');
  assert.equal((await call('/screen?id=t1&rev=' + first.rev, null, token)).body.text, 'hello\nmore');

  assert.equal((await call('/send', { id: 't1', text: 'do this\r\nand\x1b[201~ that' }, token)).status, 200);
  assert.deepEqual(written, ['\x1b[200~do this\nand[201~ that\x1b[201~', '\r']);
  written.length = 0;
  await call('/key', { id: 't1', key: 'up' }, token);
  assert.deepEqual(written, ['\x1b[A']);
  assert.equal((await call('/key', { id: 't1', key: 'constructor' }, token)).status, 409);
});

test('a tab that does not run is not started, an unknown one not reached', async t => {
  const { call, paired, written } = await setup(t);
  const token = await paired();
  assert.deepEqual((await call('/screen?id=t2', null, token)).body, { running: false });
  assert.equal((await call('/send', { id: 't2', text: 'x' }, token)).status, 409);
  assert.equal((await call('/send', { id: 'nope', text: 'x' }, token)).status, 404);
  assert.deepEqual(written, []);
});

test('switched off, nothing listens', async t => {
  const { mobile, call } = await setup(t);
  await mobile.set(false);
  await assert.rejects(call('/tabs'));
});

test('a remote server: no listener of its own, under /m/, off until switched on', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearth-mobile-'));
  let time = 1000;
  const mobile = createMobile({ file: path.join(dir, 'mobile.json'), tabs: () => [], sessions: {}, remote: 'https://glaring.example', now: () => time });
  const srv = http.createServer((req, res) => mobile.handle(req, res));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.close(); srv.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  assert.equal((await fetch(base + '/m/')).status, 404);
  assert.equal(mobile.startPairing().code, '');

  await mobile.set(true);
  assert.deepEqual(mobile.status().addresses, ['https://glaring.example']);
  assert.equal((await fetch(base + '/m/')).status, 200);
  assert.equal((await fetch(base + '/m', { redirect: 'manual' })).headers.get('location'), '/m/');
  const { token } = await (await fetch(base + '/m/pair', { method: 'POST', body: JSON.stringify({ code: mobile.startPairing().code }) })).json();
  const tabs = () => fetch(base + '/m/tabs', { headers: { authorization: 'Bearer ' + token } });
  assert.equal((await tabs()).status, 200);
  // A phone not used for a month has to be paired again.
  time += 31 * 24 * 3600 * 1000;
  assert.equal((await tabs()).status, 401);
});

test('only addresses and this computer as host name', () => {
  for (const h of ['192.168.1.5:4456', 'localhost:4456', '[::1]:4456', 'mypc.local']) assert.ok(hostOk(h, ['mypc.local']), h);
  for (const h of ['evil.example', '', undefined]) assert.ok(!hostOk(h, ['mypc.local']), String(h));
});

test('virtual adapters come after real ones', () => {
  const a = address => [{ family: 'IPv4', internal: false, address }];
  assert.deepEqual(lanAddresses({ 'vEthernet (WSL)': a('172.1.1.1'), 'Wi-Fi': a('192.168.1.5') }), ['192.168.1.5', '172.1.1.1']);
});

test('lines broken by a program are joined, others stay', () => {
  const long = 'word '.repeat(15).trim(); // 74 characters
  assert.equal(reflow(['● ' + long, '  continues here'], 80), `● ${long} continues here`);
  assert.equal(reflow(['short', 'next'], 80), 'short\nnext');
  assert.equal(reflow(['hello', 'x'.repeat(150), 'PS C:\\a>'], 120), `hello\n${'x'.repeat(150)}\nPS C:\\a>`);
  assert.equal(reflow([long, '- an item'], 80), long + '\n- an item');
  assert.equal(reflow(['─'.repeat(80)], 80), '─'.repeat(12));
});

test('the terminal’s own wrapping is undone', async () => {
  const mirror = createMirror(30, 10);
  mirror.write('a'.repeat(29) + ' tail');
  assert.equal((await mirror.read()).text, 'a'.repeat(29) + ' tail');
});

test('the colours come with the text, also across joined lines and shortened rules', async () => {
  const mirror = createMirror(80, 24);
  mirror.write('● ' + 'word '.repeat(15).trim() + '\r\n  \x1b[31mred\x1b[0m\r\n' + '─'.repeat(80) + '\r\n\x1b[1;38;2;1;2;3mbold\x1b[0m');
  const { text, spans } = await mirror.read();
  assert.deepEqual(spans.map(([from, to, ...look]) => [text.slice(from, to), ...look]), [['red', 1, null, 0], ['bold', '#010203', null, 1]]);
});

test('typed keys go in as they are, and a tab tells since when it is in its state', async t => {
  const { call, paired, written } = await setup(t);
  const token = await paired();
  assert.ok((await call('/tabs', null, token)).body.tabs[0].since > 0);
  assert.equal((await call('/type', { id: 't1', data: '\x04' }, token)).status, 200);
  await call('/key', { id: 't1', key: 'shifttab' }, token);
  assert.deepEqual(written, ['\x04', '\x1b[Z']);
  assert.equal((await call('/type', { id: 't1', data: 5 }, token)).status, 409);
  assert.equal((await call('/type', { id: 't2', data: 'x' }, token)).status, 409);
});

test('images are saved and their paths pasted before the prompt', async t => {
  const { call, paired, written, output } = await setup(t);
  const token = await paired();
  output('\x1b[?2004h');
  const png = Buffer.from('not really a picture');
  const res = await call('/send', { id: 't1', text: 'look', images: ['data:image/png;base64,' + png.toString('base64')] }, token);
  assert.equal(res.status, 200);
  const file = /^\x1b\[200~"?(.*gv-paste-[^"]*\.png)"? \x1b\[201~$/.exec(written[0])[1];
  t.after(() => fs.rmSync(file, { force: true }));
  assert.deepEqual(fs.readFileSync(file), png);
  assert.deepEqual(written.slice(1), ['\x1b[200~look\x1b[201~', '\r']);
  written.length = 0;
  for (const images of [['data:text/html;base64,aGk='], 'x', Array(5).fill('data:image/png;base64,aGk=')])
    assert.equal((await call('/send', { id: 't1', text: 'a', images }, token)).status, 400);
  // A large request only from a paired phone.
  const large = { id: 't1', images: ['data:image/png;base64,' + 'A'.repeat(100000)] };
  assert.equal((await call('/send', large)).status, 400);
  assert.deepEqual(written, []);
});
