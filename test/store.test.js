const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { openStore, dataDir, adoptHearthData, localDay } = require('../store');

test('dataDir follows the platform convention and GLARING_DATA overrides it', () => {
  assert.equal(dataDir({ APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, 'win32', 'C:\\Users\\u'), path.join('C:\\Users\\u\\AppData\\Roaming', 'glaring'));
  assert.equal(dataDir({}, 'linux', '/home/u'), path.join('/home/u', '.config', 'glaring'));
  assert.equal(dataDir({ XDG_CONFIG_HOME: '/x' }, 'linux', '/home/u'), path.join('/x', 'glaring'));
  assert.equal(dataDir({}, 'darwin', '/Users/u'), path.join('/Users/u', 'Library', 'Application Support', 'glaring'));
  assert.equal(dataDir({ GLARING_DATA: '/data', APPDATA: 'C:\\a' }, 'win32', 'C:\\u'), '/data');
});

test('what Hearth kept is taken over once, and stays where it was', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'glaring-adopt-'));
  const env = { APPDATA: root, XDG_CONFIG_HOME: root }, old = path.join(root, 'hearth');
  assert.equal(adoptHearthData(env, 'linux', root), false, 'nothing to take over');
  const before = openStore(path.join(old, 'hearth.db'));
  before.saveSettings({ init: true, set: { lang: 'de' } });
  fs.writeFileSync(path.join(old, 'tunnel.json'), '{"hostname":"pc.example.ch"}');
  assert.equal(adoptHearthData(env, 'linux', root), true);
  const to = path.join(root, 'glaring');
  assert.equal(openStore(path.join(to, 'glaring.db')).getSettings().settings.lang, 'de');
  assert.ok(fs.existsSync(path.join(to, 'tunnel.json')) && fs.existsSync(path.join(old, 'hearth.db')));
  assert.equal(adoptHearthData(env, 'linux', root), false, 'only once');
});

test('a data folder that was given keeps its place; only the database gets the new name', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glaring-adopt-'));
  openStore(path.join(dir, 'hearth.db')).saveSettings({ init: true, set: { lang: 'de' } });
  assert.equal(adoptHearthData({ HEARTH_DATA: dir }), true);
  assert.equal(openStore(path.join(dir, 'glaring.db')).getSettings().settings.lang, 'de');
});

test('settings: set, remove; a first contact only fills what is missing', () => {
  const s = openStore(':memory:');
  assert.deepEqual(s.getSettings(), { initialized: false, settings: {} });
  s.saveSettings({ init: true, set: {} }); // the app starts first, with nothing to bring
  s.saveSettings({ init: true, set: { lang: 'en', homeDir: 'C:\\work' } }); // then the old browser
  assert.deepEqual(s.getSettings(), { initialized: true, settings: { lang: 'en', homeDir: 'C:\\work' } });
  s.saveSettings({ init: true, set: { lang: 'de', moreAi: '1' } }); // another browser: adds, overwrites nothing
  assert.deepEqual(s.getSettings().settings, { lang: 'en', homeDir: 'C:\\work', moreAi: '1' });
  s.saveSettings({ set: { moreAi: null } });
  s.saveSettings({ set: { lang: 'de', homeDir: null } });
  assert.deepEqual(s.getSettings().settings, { lang: 'de' });
  s.saveSettings({ set: { ['x'.repeat(65)]: 'too long key', ok: 1 } }); // invalid entries are skipped
  assert.deepEqual(s.getSettings().settings, { lang: 'de' });
  s.close();
});

test('running time: same second from two windows counts once; old and future ticks are dropped', () => {
  const s = openStore(':memory:');
  const now = new Date(2026, 11, 20, 12, 0, 0).getTime(), t = now / 1000;
  s.addTime({ now, ticks: { tab1: { kind: 'claude', secs: [t - 2, t - 1, t] } } });
  const r = s.addTime({ now, ticks: { tab1: { kind: 'claude', secs: [t - 1, t] }, tab2: { kind: 'codex', secs: [t] } } });
  assert.deepEqual(r, { day: '2026-12-20', sec: { claude: 3, codex: 1 } });
  const r2 = s.addTime({ now, ticks: { tab3: { kind: 'shell', secs: [t - 1000, t + 60, 'x'] } } });
  assert.equal(r2.sec.shell, undefined);
  s.close();
});

test('running time: history by day, import on init, reset of a day', () => {
  const s = openStore(':memory:');
  const now = new Date(2026, 11, 20, 12).getTime();
  s.saveSettings({ init: true, hist: { '2026-12-18': { claude: 60, agy: 0 }, bad: { x: 1 } } });
  s.addTime({ now, ticks: { a: { kind: 'claude', secs: [now / 1000] } } });
  assert.deepEqual(s.timeHistory(30, now), { '2026-12-18': { claude: 60 }, '2026-12-20': { claude: 1 } });
  assert.deepEqual(s.timeHistory(2, now), { '2026-12-20': { claude: 1 } });
  s.resetDay('2026-12-20');
  assert.deepEqual(s.timeHistory(30, now), { '2026-12-18': { claude: 60 } });
  s.close();
});

test('two stores on the same file see each other (browser server and desktop app)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearth-'));
  const file = path.join(dir, 'hearth.db');
  const a = openStore(file), b = openStore(file);
  a.saveSettings({ set: { lang: 'en' } });
  assert.equal(b.getSettings().settings.lang, 'en');
  const now = Date.now(), t = Math.floor(now / 1000);
  a.addTime({ now, ticks: { x: { kind: 'claude', secs: [t] } } });
  assert.equal(b.addTime({ now, ticks: { y: { kind: 'claude', secs: [t] } } }).sec.claude, 2);
  a.close(); b.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('localDay uses the local calendar day', () => {
  assert.equal(localDay(new Date(2026, 0, 5, 23, 59).getTime()), '2026-01-05');
});

test('AI CLI running time per section: per folder and day, same second of one tab once, shells not counted', () => {
  const s = openStore(':memory:');
  const now = new Date(2026, 11, 20, 12, 0, 0).getTime(), t = now / 1000;
  s.addTime({ now, ticks: { a: { kind: 'claude', dir: 'C:\\code\\shop', secs: [t - 1, t] }, b: { kind: 'shell', dir: 'C:\\code\\api', secs: [t] } } });
  s.addTime({ now, ticks: { a: { kind: 'claude', dir: 'C:\\code\\shop', secs: [t] }, c: { kind: 'codex', dir: 'C:\\code\\shop', secs: [t] } } });
  s.addTime({ now, ticks: { d: { kind: 'claude', secs: [t] } } }); // no folder: kind only
  assert.deepEqual(s.sectionTime(30, now), {
    'C:\\code\\shop': { tot: 3, tod: 3 },
  });
  s.resetDay('2026-12-20');
  assert.deepEqual(s.sectionTime(30, now), {});
  s.close();
});

test('saveTabs merges the changes of several windows', () => {
  const s = openStore(':memory:'), key = 'consoleTabs@x';
  const tabs = () => JSON.parse(s.getSettings().settings[key]);
  s.saveTabs({ key, add: [{ id: 'a', title: '1' }] });
  s.saveTabs({ key, add: [{ id: 'b', title: '2' }] });
  assert.deepEqual(tabs().map(t => t.id), ['a', 'b']);
  s.saveTabs({ key, remove: ['a'] });
  // A window that has not heard of the close yet does not bring the tab back.
  s.saveTabs({ key, update: [{ id: 'a', title: 'x' }, { id: 'b', title: 'new' }] });
  assert.deepEqual(tabs(), [{ id: 'b', title: 'new' }]);
  assert.ok(s.saveTabs({ key: 'theme', add: [{ id: 'a' }] }).error);
});

test('the conversation of a tab is saved for its own CLI only', () => {
  const s = openStore(':memory:');
  const key = 'consoleTabs@x';
  s.saveTabs({ key, add: [{ id: 'a', shell: 'claude', kind: 'claude' }, { id: 'b', shell: 'pwsh', kind: 'codex', resume: 'old' }] });
  const tabs = () => JSON.parse(s.getSettings().settings[key]);
  s.setConversation(key, 'a', 'claude', 'abc');
  s.setConversation(key, 'b', 'claude', 'not-its-cli');
  s.setConversation(key, 'gone', 'claude', 'zzz');
  assert.deepEqual(tabs().map(t => [t.id, t.resume, t.blank]), [['a', 'abc', false], ['b', 'old', undefined]]);
  s.setConversation(key, 'a', 'claude', ''); // cleared: nothing to resume yet
  assert.deepEqual([tabs()[0].resume, tabs()[0].blank], ['', true]);
  s.close();
});

test('a new installation is one whose database was just made and that no browser brought values to', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'glaring-new-')), 'glaring.db');
  const first = openStore(file);
  assert.equal(first.isNewInstall(), true);
  first.saveSettings({ init: true, set: {} }); // a new browser has nothing to bring
  first.close();
  const again = openStore(file);
  assert.equal(again.isNewInstall(), true, 'stays so until the guide is done, which is a setting');
  again.saveSettings({ init: true, set: { lang: 'de' } }); // a browser from before
  assert.equal(again.isNewInstall(), false);
  again.close();
  // A database made before this existed, e.g. taken over from Hearth.
  const { DatabaseSync } = require('node:sqlite');
  const old = path.join(path.dirname(file), 'old.db'), db = new DatabaseSync(old);
  db.exec('create table meta (key text primary key, value text)');
  db.close();
  const upgraded = openStore(old);
  assert.equal(upgraded.isNewInstall(), false);
  upgraded.close();
});

test('pages of a section are kept in the file until they are removed', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'glaring-docs-')), 'g.db');
  let s = openStore(file);
  const id = s.putDoc({ dir: '/work', title: 'Report', html: 'one' });
  const other = s.putDoc({ dir: '/work', title: 'Chart', html: 'x' });
  assert.equal(s.putDoc({ dir: '/work', title: 'Report', html: 'two' }), id, 'same title: replaced');
  s.close();
  s = openStore(file);
  assert.deepEqual(s.docs().map(d => d.title), ['Report', 'Chart']);
  assert.equal(s.doc(id).html, 'two');
  s.removeDocs([id, other]);
  assert.deepEqual(s.docs(), []);
  s.close();
});
