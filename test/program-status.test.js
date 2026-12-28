const test = require('node:test');
const assert = require('node:assert/strict');
const { createStatusReader, createRecords, parseReport, withoutQueries, unattendedReplies, SUPPORTED, DA1_REPLY } = require('../program-status');
const { createPtySessions } = require('../pty-sessions');
const { createFakePty, createListener } = require('./fake-pty');

const b64 = s => Buffer.from(s, 'utf8').toString('base64');
const osc = (payload, end = '\x07') => `\x1b]7501;${payload}${end}`;
const read = (...chunks) => {
  const reader = createStatusReader();
  let out = '';
  const events = [];
  for (const c of chunks) { const r = reader.feed(c); out += r.out; events.push(...r.events); }
  return { out, events };
};

test('report: state is required, unknown keys and broken pairs are skipped, the last one wins', () => {
  assert.deepEqual(parseReport('junk:state=working:x=1:=2:state=blocked:kind=permission:app=claude-code:msg=' + b64('approve Write: ä')),
    { state: 'blocked', id: '', app: 'claude-code', kind: 'permission', msg: 'approve Write: ä', title: '' });
  assert.equal(parseReport('app=x'), null);
  assert.equal(parseReport('state=sleeping'), null);
  assert.equal(parseReport('state=done:kind=question').kind, '', 'kind only with blocked');
  assert.equal(parseReport('state=working:id=a/b').id, 'a/b');
  assert.equal(parseReport('state=working:id=a//b'), null);
});

test('report: bad base64, bad UTF-8 or control characters reject all of it', () => {
  for (const msg of ['a', '%%%%', Buffer.from([0xff, 0xfe]).toString('base64'), b64('a\x1b[31m'), b64('a\nb'), b64('a\x9bb')])
    assert.equal(parseReport('state=working:msg=' + msg), null, msg);
  assert.equal(parseReport('state=working:title=a'), null);
  assert.equal(parseReport('state=working:msg=' + b64('<b>x</b>')).msg, '<b>x</b>', 'kept as text');
});

test('reader: takes reports, the query and DA1 out of the output, in order', () => {
  const { out, events } = read(`a${osc('?')}b\x1b[cc${osc('state=idle', '\x1b\\')}d\x1b[0c\x1b[31m\x1b]0;title\x07`);
  assert.equal(out, 'abcd\x1b[31m\x1b]0;title\x07');
  assert.deepEqual(events.map(e => e.type), ['query', 'da1', 'report', 'da1']);
});

test('reader: a sequence split anywhere gives the same result', () => {
  const data = `x${osc('?')}\x1b[c y${osc('state=working:msg=' + b64('hi'), '\x1b\\')}z\x1b]9;9;C:\\w\x07!`;
  const whole = read(data);
  for (let i = 1; i < data.length; i++) assert.deepEqual(read(data.slice(0, i), data.slice(i)), whole, `split at ${i}`);
  assert.deepEqual(read(...data), whole, 'one character at a time');
});

test('reader: too long, broken off or other sequences are not reports', () => {
  assert.deepEqual(read(osc('state=working:x=' + 'y'.repeat(4096))).events, []);
  // Without an end it is not held back for ever.
  const open = '\x1b]7501;state=working:' + 'y'.repeat(5000);
  assert.equal(read(open).out, open);
  assert.deepEqual(read('\x1b]7501;state=working\x1b[1mz').events, []);
  assert.equal(read('\x1b[>c\x1b[6n').out, '\x1b[>c\x1b[6n');
  assert.equal(withoutQueries('a\x1b[>c\x1b[6n\x1b[?2026$p\x1b]11;?\x07\x1b]10;#fff\x07\x1b[31mb'), 'a\x1b]10;#fff\x07\x1b[31mb');
});

test('records: a waiting one wins, then a working one, then the root; clear removes descendants', () => {
  const records = createRecords();
  const apply = payload => records.apply(parseReport(payload));
  apply('state=done:app=claude-code');
  apply('state=working:id=a');
  apply('state=blocked:id=a/b');
  assert.deepEqual([records.current().state, records.current().app], ['blocked', 'claude-code']);
  apply('state=clear:id=a');
  assert.equal(records.current().state, 'done');
  apply('state=working');
  records.dropRunning();
  assert.equal(records.current(), null);
  apply('state=error');
  records.dropRunning();
  assert.equal(records.current().state, 'error', 'done and error survive');
  apply('state=clear');
  assert.equal(records.current(), null);
});

// ---- in a tab: precedence against hooks, several windows ----

function setup(platform = 'win32') {
  const pty = createFakePty();
  const sessions = createPtySessions({ spawn: pty.spawn, exists: () => true, homedir: () => '/home', platform, env: {} });
  const window = (o = {}) => {
    const l = createListener();
    l.state = (state, replay, cli, status) => l.events.push({ type: 'state', state, replay, cli, ...(status ? { msg: status.msg, kind: status.kind } : {}) });
    const handle = sessions.attach({ id: 't1', cwd: '/work', shell: 'pwsh', cols: 100, rows: 30, ...o }, l);
    return { l, handle, states: () => l.events.filter(e => e.type === 'state'), data: () => l.events.filter(e => e.type === 'data').map(e => e.data).join('') };
  };
  return { pty, sessions, window };
}

test('the server answers the query before DA1, once, with or without a window', () => {
  const { pty, window } = setup();
  const a = window(), b = window();
  const term = pty.spawned[0];
  term.emitData(osc('?') + '\x1b[c');
  assert.deepEqual(term.written, [SUPPORTED, DA1_REPLY]);
  a.handle.detach(); b.handle.detach();
  term.emitData(osc('?'));
  term.emitData('\x1b[c');
  assert.deepEqual(term.written.slice(2), [SUPPORTED, DA1_REPLY]);
  const c = window();
  assert.equal(c.data(), '', 'nothing of it is replayed');
});

test('a terminal request goes to one window, the tab showing one, and is not replayed', () => {
  const { pty, window } = setup();
  const watching = window({ bg: true }), showing = window();
  pty.spawned[0].emitData('a\x1b[6nb');
  assert.equal(showing.data(), 'a\x1b[6nb');
  assert.equal(watching.data(), 'ab');
  assert.equal(window().data(), 'ab');
});

test('program status: told when it changes, replayed as such', () => {
  const { pty, window } = setup();
  const w = window();
  const term = pty.spawned[0];
  const msg = b64('approve Write: x');
  term.emitData(osc('state=working:app=claude-code'));
  term.emitData(osc('state=working:app=claude-code'));
  term.emitData(osc('state=blocked:kind=permission:app=claude-code:msg=' + msg));
  assert.deepEqual(w.states(), [
    { type: 'state', state: 'working', replay: false, cli: 'claude', msg: '', kind: '' },
    { type: 'state', state: 'waiting', replay: false, cli: 'claude', msg: 'approve Write: x', kind: 'permission' },
  ]);
  assert.deepEqual(window().states(), [{ type: 'state', state: 'waiting', replay: true, cli: 'claude', msg: 'approve Write: x', kind: 'permission' }]);
});

test('precedence: while the program reports, its hooks do not set the state', () => {
  const { pty, sessions, window } = setup();
  const w = window();
  const term = pty.spawned[0];
  assert.equal(sessions.setState('t1', 'idle', 'claude'), true, 'hooks as before while nothing is reported');
  term.emitData(osc('state=working:app=claude-code'));
  for (const state of ['done', 'waiting', 'working', 'end']) assert.equal(sessions.setState('t1', state, 'claude'), false, state);
  term.emitData(osc('state=done:app=claude-code'));
  assert.equal(sessions.setState('t1', 'done', 'claude'), false);
  assert.deepEqual(w.states().map(s => s.state), ['idle', 'working', 'done']);
  // The session ends: the hooks count again.
  assert.equal(sessions.setState('t1', 'end', 'claude'), true);
  assert.equal(sessions.setState('t1', 'working', 'claude'), true);
});

test('working and waiting end with the shell prompt or clear; hooks then count again', () => {
  for (const back of ['\x1b]9;9;/work\x07', osc('state=clear')]) {
    const { pty, sessions, window } = setup();
    const w = window();
    pty.spawned[0].emitData(osc('state=working:app=claude-code'));
    pty.spawned[0].emitData(back);
    assert.deepEqual(w.states().map(s => s.state), ['working', 'end']);
    assert.equal(sessions.setState('t1', 'working', 'codex'), true);
  }
  const { pty, sessions, window } = setup();
  const w = window();
  pty.spawned[0].emitData(osc('state=error:msg=' + b64('boom')) + '\x1b]9;9;/work\x07');
  assert.deepEqual(w.states().map(s => [s.state, s.msg]), [['error', 'boom']], 'an error survives');
  assert.equal(sessions.setState('t1', 'working', 'codex'), true);
});

test('Windows: the bundled ConPTY, and the system\'s when that one cannot start', () => {
  const { pty, window } = setup();
  window();
  assert.equal(pty.spawned[0].opts.useConptyDll, true);
  const tried = [];
  const sessions = createPtySessions({
    spawn: (file, args, opts) => { tried.push(!!opts.useConptyDll); if (opts.useConptyDll) throw new Error('no conpty.dll'); return pty.spawn(file, args, opts); },
    exists: () => true, homedir: () => '/home', platform: 'win32', env: {},
  });
  const l = createListener();
  sessions.attach({ id: 't2', cwd: '/work', shell: 'cmd', cols: 100, rows: 30 }, l);
  assert.deepEqual(tried, [true, false]);
  assert.ok(!l.events.some(e => e.type === 'exit'));
  const linux = setup('linux');
  linux.window();
  assert.ok(!('useConptyDll' in linux.pty.spawned[0].opts));
});

test('without a window the cursor position and status requests are answered', () => {
  assert.equal(unattendedReplies('a\x1b[6nb\x1b[5n\x1b[?6n'), '\x1b[1;1R\x1b[0n\x1b[?1;1R');
  assert.equal(unattendedReplies('\x1b[2J\x1b[6;1H text'), '');
});
