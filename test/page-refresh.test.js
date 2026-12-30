// Saved pages built again, on the button and at set times.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openStore } = require('../store');
const { createPageRefresh } = require('../page-refresh');

function setup() {
  const store = openStore(':memory:');
  const id = store.putDoc({ dir: '/work', title: 'Tasks', html: 'x' });
  const opened = [], dropped = [], runs = [];
  const running = new Set();
  const refresh = createPageRefresh({
    store: () => store, serverId: () => 'a',
    bots: { prepare: run => (runs.push(run), 'run' + runs.length) },
    alive: tab => running.has(tab),
    open: run => { const tab = 'b' + (opened.push(run)); running.add(tab); return tab; },
    drop: tab => { dropped.push(tab); running.delete(tab); },
  });
  const state = () => store.docs()[0].refresh;
  return { store, id, refresh, state, opened, dropped, runs };
}
const at = (h, m = 0, d = 1) => new Date(2027, 0, d, h, m);
const set = { prompt: 'list my tasks', cli: 'copilot', yolo: false };

test('the button starts a run in the folder of the page and closes the one before', () => {
  const { id, refresh, state, opened, dropped, runs } = setup();
  assert.throws(() => refresh.start(id), /no prompt/);
  refresh.shown(id, { prompt: 'list my tasks', cli: 'claude' });
  refresh.start(id);
  assert.deepEqual(opened[0], { cwd: '/work', shell: 'claude', title: '↻ Tasks', task: 'run1' });
  assert.equal(runs[0].rights, 'ask');
  assert.match(runs[0].task, /exactly the title "Tasks"[\s\S]*list my tasks/);
  assert.equal(state().pending, true);
  assert.equal(refresh.ownerOf('b1').id, id);
  refresh.shown(id, { prompt: '', cli: 'claude' });
  assert.equal(state().pending, false);
  refresh.start(id);
  assert.deepEqual(dropped, ['b1']);
});

test('an agent does not change what runs by itself', () => {
  const { id, refresh, state } = setup();
  refresh.save(id, { ...set, yolo: true, schedule: null });
  refresh.shown(id, { prompt: 'something else', cli: 'claude' });
  assert.equal(state().prompt, 'list my tasks');
  assert.equal(state().cli, 'copilot');
});

test('a daily time passed today counts from tomorrow and runs once a day', () => {
  const { id, refresh, opened } = setup();
  refresh.save(id, { ...set, schedule: { type: 'daily', time: '08:00' } }, at(9));
  refresh.tick(at(9, 1));
  assert.equal(opened.length, 0);
  refresh.tick(at(8, 0, 2));
  refresh.shown(id, { prompt: '', cli: 'copilot' });
  refresh.tick(at(8, 1, 2));
  assert.equal(opened.length, 1);
});

test('an interval waits for a run that has not shown its page, but not for ever', () => {
  const { id, refresh, opened } = setup();
  refresh.save(id, { ...set, schedule: { type: 'every', minutes: 15 } }, at(9));
  refresh.tick(at(9, 14));
  assert.equal(opened.length, 0);
  refresh.tick(at(9, 15));
  refresh.tick(at(9, 31));
  assert.equal(opened.length, 1);
  refresh.tick(at(9, 46));
  assert.equal(opened.length, 2);
});

test('a time needs a prompt and a known form', () => {
  const { id, refresh } = setup();
  assert.throws(() => refresh.save(id, { ...set, prompt: '', schedule: { type: 'every', minutes: 15 } }), /needs a prompt/);
  assert.throws(() => refresh.save(id, { ...set, schedule: { type: 'every', minutes: 1 } }), /interval or a time/);
});
