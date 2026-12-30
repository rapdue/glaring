const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { embedImages } = require('../page-images');
const { createMcp } = require('../mcp');
const { createPtySessions, resolveShell } = require('../pty-sessions');
const { createFakePty, createListener } = require('./fake-pty');

async function setup(t) {
  const pty = createFakePty();
  const sessions = createPtySessions({ spawn: pty.spawn, exists: () => true, homedir: () => '/home' });
  const listener = createListener(), shown = [], saved = new Map();
  const pages = tab => (tab === 't1' ? [...saved].map(([title, html]) => ({ title, html: () => html })) : null);
  const show = (tab, page) => sessions.show(tab, saved.set(page.title, page.html).size);
  let onShown = () => {};
  listener.questions = q => { shown.push(q); onShown(); };
  const handle = sessions.attach({ id: 't1', cwd: '/work', shell: 'pwsh', cols: 100, rows: 30 }, listener);
  const server = http.createServer(createMcp({ ask: sessions.ask, show, pages }));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const rpc = (method, params, { id = 1, tab = 't1', signal } = {}) => fetch(`http://127.0.0.1:${server.address().port}/`, {
    method: 'POST', headers: { 'x-glaring-tab': tab }, signal, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  const ask = (questions, o) => rpc('tools/call', { name: 'ask_user', arguments: { questions } }, o);
  const next = () => new Promise(r => { onShown = r; });
  const resultOf = async res => JSON.parse((await res.text()).split('data: ')[1]).result.content[0].text;
  return { pty, sessions, handle, saved, shown, rpc, ask, next, resultOf };
}

test('the handshake offers the tool', async t => {
  const { rpc } = await setup(t);
  const init = await (await rpc('initialize', { protocolVersion: '2025-03-26' })).json();
  assert.equal(init.result.protocolVersion, '2025-03-26');
  const list = await (await rpc('tools/list')).json();
  assert.deepEqual(list.result.tools.map(x => x.name), ['ask_user', 'show_page', 'read_page']);
});

test('a call waits for the answers of the tab and returns them', async t => {
  const { handle, shown, ask, next, resultOf } = await setup(t);
  const seen = next();
  const res = await ask([{ title: 'Which port?', recommendation: '4455' }, { title: 'Name?' }]);
  await seen;
  handle.answer(shown[0].id - 1, ['stale']); // other questions: ignored
  assert.equal(shown.length, 1);
  handle.answer(shown[0].id, ['4000', '  ']);
  assert.equal(await resultOf(res), 'The user answered in Glaring:\n\n1. Which port?\nAnswer: 4000\n\n2. Name?\nAnswer: (left open)');
  assert.equal(shown.at(-1), null);
});

test('dismissed, replaced and closed tabs end the call', async t => {
  const { sessions, handle, shown, ask, next, resultOf } = await setup(t);
  const first = await ask([{ title: 'a' }]);
  const second = await ask([{ title: 'b' }], { id: 2 });
  assert.match(await resultOf(first), /newer questions/);
  handle.answer(shown.at(-1).id, null);
  assert.match(await resultOf(second), /dismissed/);
  const third = await ask([{ title: 'c' }], { id: 3 });
  sessions.kill('t1');
  assert.match(await resultOf(third), /session was closed/);
});

test('a client that goes away takes its questions along', async t => {
  const { shown, ask, next } = await setup(t);
  const stop = new AbortController();
  await ask([{ title: 'a' }], { signal: stop.signal });
  const gone = next();
  stop.abort();
  await gone;
  assert.equal(shown.at(-1), null);
});

test('a window attaching later gets the open questions', async t => {
  const { sessions, ask } = await setup(t);
  await ask([{ title: 'a' }]);
  const late = createListener(), got = [];
  late.questions = (q, replay) => q && got.push([q.questions[0].title, replay]);
  sessions.attach({ id: 't1', shell: 'pwsh', cols: 100, rows: 30 }, late);
  assert.deepEqual(got, [['a', true]]);
});

test('no tab, no questions', async t => {
  const { ask } = await setup(t);
  const body = await (await ask([{ title: 'a' }], { tab: 'nope' })).json();
  assert.equal(body.result.isError, true);
  assert.equal((await (await ask([])).json()).result.isError, true);
});

test('local pictures are put into a page, other files are not', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gv-page-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const png = path.join(dir, 'a b.png'), fake = path.join(dir, 'secret.png');
  const bytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('rest')]);
  fs.writeFileSync(png, bytes);
  fs.writeFileSync(fake, 'token=abc');
  const data = 'data:image/png;base64,' + bytes.toString('base64');
  assert.equal(embedImages(`<img alt="x" src="${png}"><img src='${pathToFileURL(png)}'>`), `<img alt="x" src="${data}"><img src='${data}'>`);
  const web = '<img src="data:image/png;base64,AA"><img src="https://example.org/a.png"><a href="/x">x</a>';
  assert.equal(embedImages(web), web);
  for (const [src, why] of [[fake, /not a PNG/], [path.join(dir, 'none.png'), /ENOENT/], ['\\\\host\\share\\a.png', /network share/], ['//host/share/a.png', /network share/]])
    assert.throws(() => embedImages(`<img src="${src}">`), why);
  const { rpc } = await setup(t);
  const { result } = await (await rpc('tools/call', { name: 'show_page', arguments: { title: 'x', html: `<img src="${fake}">` } })).json();
  assert.equal(result.isError, true);
});

test('a page is handed over, unless the tab or the page is missing', async t => {
  const { rpc } = await setup(t);
  const call = async (args, o) => (await (await rpc('tools/call', { name: 'show_page', arguments: args }, o)).json()).result;
  assert.equal((await call({ title: 'Report', html: '<p>hi</p>' })).isError, undefined);
  assert.equal((await call({ title: 'x', html: 'x'.repeat(500001) })).isError, true);
  assert.equal((await call({ title: '', html: '<p></p>' })).isError, true);
  assert.equal((await call({ title: 'x', html: '<p></p>' }, { tab: 'nope' })).isError, true);
});

test('saved pages are listed and read, their pictures kept out of the text', async t => {
  const { rpc, saved } = await setup(t);
  const call = async (name, args, o) => (await (await rpc('tools/call', { name, arguments: args }, o)).json()).result;
  const read = async args => (await call('read_page', args)).content[0].text;
  assert.match(await read({}), /No pages/);
  const url = 'data:image/png;base64,' + 'A'.repeat(400);
  await call('show_page', { title: 'Report', html: `<p>one</p><img src="${url}">` });
  assert.equal(await read({}), 'Report');
  const html = await read({ title: 'Report' });
  assert.match(html, /^<p>one<\/p><img src="glaring-image:[0-9a-f]{16}">$/);
  await call('show_page', { title: 'Report', html: html.replace('one', 'two') });
  assert.equal(saved.get('Report'), `<p>two</p><img src="${url}">`);
  assert.equal((await call('show_page', { title: 'x', html: '<img src="glaring-image:0000000000000000">' })).isError, true);
  assert.equal((await call('read_page', { title: 'none' })).isError, true);
  assert.equal((await call('read_page', {}, { tab: 'nope' })).isError, true);
});

test('the AI CLIs are started with the MCP server, each in its own way', () => {
  const lin = { platform: 'linux', env: { SHELL: '/bin/bash' }, exists: p => p === '/bin/bash', mcp: { claude: "/o'x/mcp.json" } };
  assert.equal(resolveShell('claude', { ...lin, resume: '__last__' }).args[1],
    `echo; claude --mcp-config '/o'\\''x/mcp.json' --allowedTools mcp__glaring__ask_user mcp__glaring__show_page mcp__glaring__read_page mcp__glaring__list_agents mcp__glaring__plan_handoff mcp__glaring__handoff --continue; exec "/bin/bash" -il`);
  assert.equal(resolveShell('codex', lin).args[1], 'echo; codex --no-daemon; exec "/bin/bash" -il');
  const win = { platform: 'win32', env: {}, exists: () => false, mcp: { claude: "C:\\a b\\o'x.json" } };
  assert.match(resolveShell('claude', win).args[3], /claude --mcp-config 'C:\\a b\\o''x\.json' --allowedTools/);
  assert.deepEqual(resolveShell('claude', { ...win, via: 'cmd', resume: 'abc' }),
    { file: 'cmd.exe', args: ['/k', 'claude', '--mcp-config', win.mcp.claude, '--allowedTools', 'mcp__glaring__ask_user', 'mcp__glaring__show_page', 'mcp__glaring__read_page', 'mcp__glaring__list_agents', 'mcp__glaring__plan_handoff', 'mcp__glaring__handoff', '--resume', 'abc'] });
  assert.deepEqual(resolveShell('codex', { ...win, via: 'cmd' }).args, ['/k', 'codex --no-daemon']);

  const all = { ...win, mcp: { copilot: 'C:\\d\\mcp-copilot.json', codex: 'http://127.0.0.1:1/api/mcp', opencode: true } };
  const line = id => resolveShell(id, all).args[3];
  assert.match(line('copilot'), /copilot --additional-mcp-config '@C:\\d\\mcp-copilot\.json' --allow-tool=glaring$/);
  assert.match(line('codex'), /codex --no-daemon -c mcp_servers\.glaring\.url=http:\/\/127\.0\.0\.1:1\/api\/mcp -c /);
  assert.match(line('opencode'), /opencode --standalone$/);
  assert.match(line('agy'), /agy$/);
});
