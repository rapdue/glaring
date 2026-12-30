// Glaring's own data: one SQLite file per user, shared by every Glaring server of that user
// (browser server, desktop app), so they all see the same settings, labels and running time.
//   Windows  %APPDATA%\glaring\glaring.db
//   macOS    ~/Library/Application Support/glaring/glaring.db
//   Linux    $XDG_CONFIG_HOME/glaring/glaring.db (~/.config)
//   GLARING_DATA=<folder> overrides the folder (Docker: a mounted volume).
const fs = require('fs');
const os = require('os');
const path = require('path');

const given = env => env.GLARING_DATA || env.HEARTH_DATA || '';
function userFolder(name, env, platform, home) {
  if (platform === 'win32') return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), name);
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', name);
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), name);
}
const dataDir = (env = process.env, platform = process.platform, home = os.homedir()) => given(env) || userFolder('glaring', env, platform, home);

/**
 * Takes over what Hearth, as Glaring was called before 2.0, kept: once, and the old files stay.
 * The database goes last, so that an interrupted copy is made again.
 */
function adoptHearthData(env = process.env, platform = process.platform, home = os.homedir()) {
  const to = dataDir(env, platform, home), from = given(env) || userFolder('hearth', env, platform, home);
  const db = path.join(to, 'glaring.db'), old = path.join(from, 'hearth.db');
  if (fs.existsSync(db) || !fs.existsSync(old)) return false;
  fs.mkdirSync(to, { recursive: true });
  for (const name of ['remote.json', 'tunnel.json', 'mobile.json']) {
    const source = path.join(from, name), target = path.join(to, name);
    if (fs.existsSync(source) && !fs.existsSync(target)) fs.copyFileSync(source, target);
  }
  if (fs.existsSync(old + '-wal')) fs.copyFileSync(old + '-wal', db + '-wal');
  fs.copyFileSync(old, db + '.tmp');
  fs.renameSync(db + '.tmp', db);
  return true;
}

const MAX_KEY = 64;
const MAX_VALUE = 1 << 20;
const TICK_MEMORY = 120; // seconds a counted tick is remembered, to drop the same second sent twice

// file: path of the database, or ':memory:' for tests.
function openStore(file) {
  if (!file) { adoptHearthData(); file = path.join(dataDir(), 'glaring.db'); }
  const { DatabaseSync } = require('node:sqlite');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  // A database this call creates: nobody has used Glaring here yet (Hearth's data was copied before).
  const fresh = !db.prepare(`select 1 from sqlite_master where type = 'table'`).get();
  db.exec(`
    pragma journal_mode = wal;
    pragma busy_timeout = 3000;
    create table if not exists meta (key text primary key, value text);
    create table if not exists settings (key text primary key, value text not null);
    create table if not exists ai_time (day text not null, kind text not null, sec integer not null default 0, primary key (day, kind));
    -- pages an AI CLI shows (show_page): kept until they or their section are closed
    create table if not exists docs (id integer primary key autoincrement, dir text not null, title text not null, html text not null, updated integer not null, refresh text not null default '{}', unique (dir, title));
    create table if not exists section_time (day text not null, dir text not null, sec integer not null default 0, primary key (day, dir));
    create table if not exists passkeys (id text primary key, public_key blob not null, counter integer not null, name text not null, created integer not null, used integer not null);
    create table if not exists logins (hash text primary key, passkey text not null, label text not null, created integer not null, used integer not null);
    create table if not exists setup_links (hash text primary key, expires integer not null);
    create table if not exists pair_codes (hash text primary key, expires integer not null);
    -- logins that are a paired Glaring (auth.js), not a browser
    create table if not exists paired_logins (hash text primary key);
  `);
  // Pages saved before they could be built again.
  if (!db.prepare(`select 1 from pragma_table_info('docs') where name = 'refresh'`).get()) db.exec(`alter table docs add column refresh text not null default '{}'`);
  if (fresh) db.exec(`insert or ignore into meta (key, value) values ('new_install', '1')`);
  const q = {
    initialized: db.prepare(`select 1 from meta where key = 'initialized'`),
    markInit: db.prepare(`insert or ignore into meta (key, value) values ('initialized', datetime('now'))`),
    newInstall: db.prepare(`select 1 from meta where key = 'new_install'`),
    markUsed: db.prepare(`delete from meta where key = 'new_install'`),
    all: db.prepare(`select key, value from settings`),
    putNew: db.prepare(`insert or ignore into settings (key, value) values (?, ?)`),
    put: db.prepare(`insert into settings (key, value) values (?, ?) on conflict (key) do update set value = excluded.value`),
    del: db.prepare(`delete from settings where key = ?`),
    add: db.prepare(`insert into ai_time (day, kind, sec) values (?, ?, ?) on conflict (day, kind) do update set sec = sec + excluded.sec`),
    seed: db.prepare(`insert or ignore into ai_time (day, kind, sec) values (?, ?, ?)`),
    day: db.prepare(`select kind, sec from ai_time where day = ?`),
    since: db.prepare(`select day, kind, sec from ai_time where day >= ? order by day`),
    clearDay: db.prepare(`delete from ai_time where day = ?`),
    addSec: db.prepare(`insert into section_time (day, dir, sec) values (?, ?, ?) on conflict (day, dir) do update set sec = sec + excluded.sec`),
    secSince: db.prepare(`select day, dir, sec from section_time where day >= ?`),
    clearSecDay: db.prepare(`delete from section_time where day = ?`),
    putDoc: db.prepare(`insert into docs (dir, title, html, updated) values (?, ?, ?, ?) on conflict (dir, title) do update set html = excluded.html, updated = excluded.updated returning id`),
    docs: db.prepare(`select id, dir, title, updated, refresh from docs order by id`),
    setRefresh: db.prepare(`update docs set refresh = ? where id = ?`),
    doc: db.prepare(`select html from docs where id = ?`),
    removeDoc: db.prepare(`delete from docs where id = ?`),
  };
  const tx = fn => { db.exec('begin immediate'); try { const r = fn(); db.exec('commit'); return r; } catch (e) { db.exec('rollback'); throw e; } };
  const seen = new Map(); // tab id -> Set of epoch seconds already counted

  const settings = () => Object.fromEntries(q.all.all().map(r => [r.key, r.value]));
  const valid = (k, v) => typeof k === 'string' && k.length > 0 && k.length <= MAX_KEY && (v === null || (typeof v === 'string' && v.length <= MAX_VALUE));
  const dayTotals = day => Object.fromEntries(q.day.all(day).map(r => [r.kind, r.sec]));

  // Login of a server reachable over the network (auth.js). Times in ms; tokens come in as hashes.
  const a = {
    addSetup: db.prepare(`insert into setup_links (hash, expires) values (?, ?)`),
    setup: db.prepare(`select expires from setup_links where hash = ?`),
    takeSetup: db.prepare(`delete from setup_links where hash = ?`),
    revokeSetups: db.prepare(`delete from setup_links`),
    dropSetups: db.prepare(`delete from setup_links where expires <= ?`),
    addPairCode: db.prepare(`insert into pair_codes (hash, expires) values (?, ?)`),
    takePairCode: db.prepare(`delete from pair_codes where hash = ? and expires > ?`),
    dropPairCodes: db.prepare(`delete from pair_codes where expires <= ?`),
    addPasskey: db.prepare(`insert into passkeys (id, public_key, counter, name, created, used) values (?, ?, ?, ?, ?, ?)`),
    passkey: db.prepare(`select id, public_key as publicKey, counter, name, created, used from passkeys where id = ?`),
    passkeys: db.prepare(`select id, name, created, used from passkeys order by created`),
    usePasskey: db.prepare(`update passkeys set counter = ?, used = ? where id = ?`),
    removePasskey: db.prepare(`delete from passkeys where id = ?`),
    addSession: db.prepare(`insert into logins (hash, passkey, label, created, used) values (?, ?, ?, ?, ?)`),
    session: db.prepare(`select passkey, label, created, used, hash in (select hash from paired_logins) as paired from logins where hash = ?`),
    sessions: db.prepare(`select hash, passkey, label, created, used, hash in (select hash from paired_logins) as paired from logins order by used desc`),
    addPaired: db.prepare(`insert into paired_logins (hash) values (?)`),
    dropPaired: db.prepare(`delete from paired_logins where hash not in (select hash from logins)`),
    touchSession: db.prepare(`update logins set used = ? where hash = ?`),
    removeSession: db.prepare(`delete from logins where hash = ?`),
    removeSessionsOf: db.prepare(`delete from logins where passkey = ?`),
  };
  const auth = {
    addSetup(hash, expires, now) { a.dropSetups.run(now); a.addSetup.run(hash, expires); },
    setupExpires: hash => a.setup.get(hash)?.expires || 0,
    // true for the one caller that used the link up.
    takeSetup: hash => a.takeSetup.run(hash).changes === 1,
    revokeSetups() { a.revokeSetups.run(); },
    addPairCode(hash, expires, now) { a.dropPairCodes.run(now); a.addPairCode.run(hash, expires); },
    // true for the one caller that used the code up.
    takePairCode: (hash, now) => a.takePairCode.run(hash, now).changes === 1,
    addPasskey({ id, publicKey, counter, name, at }) { a.addPasskey.run(id, publicKey, counter, name, at, at); },
    passkey: id => a.passkey.get(id) || null,
    passkeys: () => a.passkeys.all(),
    usePasskey(id, counter, at) { a.usePasskey.run(counter, at, id); },
    removePasskey(id) { tx(() => { a.removeSessionsOf.run(id); a.dropPaired.run(); a.removePasskey.run(id); }); },
    addSession({ hash, passkey, label, at, paired }) { tx(() => { a.addSession.run(hash, passkey, label, at, at); if (paired) a.addPaired.run(hash); }); },
    session: hash => a.session.get(hash) || null,
    sessions: () => a.sessions.all(),
    touchSession(hash, at) { a.touchSession.run(at, hash); },
    removeSession(hash) { tx(() => { a.removeSession.run(hash); a.dropPaired.run(); }); },
    // Everything about logins, for the tests.
    dump: () => ['passkeys', 'logins', 'setup_links', 'paired_logins'].map(t => db.prepare(`select * from ${t}`).all()),
  };

  return {
    file,
    auth,
    // { initialized, settings: {key: string} }
    getSettings() { return { initialized: !!q.initialized.get(), settings: settings() }; },

    // True where the setup guide is offered: a new installation, not one that had a database before.
    isNewInstall() { return !!q.newInstall.get(); },

    // set: {key: string | null (removes)}. init is a browser's first contact: its old values
    // (and running-time history {day: {kind: sec}}) only fill what the database does not have yet.
    saveSettings({ set = {}, init = false, hist = null } = {}) {
      tx(() => {
        for (const [k, v] of Object.entries(set)) {
          if (!valid(k, v) || (init && v === null)) continue;
          if (v === null) q.del.run(k); else (init ? q.putNew : q.put).run(k, v);
        }
        if (init && hist && typeof hist === 'object') {
          for (const [day, kinds] of Object.entries(hist)) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !kinds || typeof kinds !== 'object') continue;
            for (const [kind, sec] of Object.entries(kinds)) if (Number.isInteger(sec) && sec > 0) q.seed.run(day, String(kind).slice(0, 32), sec);
          }
        }
        if (init) q.markInit.run();
        // A browser that brings values from before: not a new user, although the database is new.
        if (init && (Object.keys(set).length || (hist && Object.keys(hist).length))) q.markUsed.run();
      });
      return this.getSettings();
    },

    // Changes one window made to the list of open tabs (key holds it as JSON). Merged here, so
    // windows working at the same time do not overwrite each other's tabs. add: new tabs;
    // update: changed ones, ignored when another window has closed them; remove: ids.
    saveTabs({ key = '', add = [], update = [], remove = [] } = {}) {
      if (!/^consoleTabs(@|$)/.test(key) || key.length > MAX_KEY) return { error: 'bad key' };
      return tx(() => {
        let list = [];
        try { list = JSON.parse(settings()[key] || '[]'); } catch {}
        const byId = new Map(list.map(t => [t.id, t]));
        for (const t of add) if (t && t.id) byId.set(t.id, t);
        for (const t of update) if (t && byId.has(t.id)) byId.set(t.id, t);
        for (const id of remove) byId.delete(id);
        const value = JSON.stringify([...byId.values()]);
        if (valid(key, value)) q.put.run(key, value);
        return { value };
      });
    },

    // The conversation an AI CLI reported for its tab ('' = nothing to resume). The windows save it
    // too, but none may be open, as on a remote server.
    setConversation(key, id, cli, conversation) {
      let list = [];
      try { list = JSON.parse(settings()[key] || '[]'); } catch {}
      const tab = list.find(t => t.id === id);
      if (tab && (tab.kind || tab.shell) === cli) this.saveTabs({ key, update: [{ ...tab, resume: conversation, blank: !conversation }] });
    },

    // ticks: {tabId: {kind, secs: [epoch seconds the tab was working]}}. A second already counted
    // for that tab (another window showing the same session) is not counted again.
    // Days are local calendar days of the server. Returns today's totals.
    addTime({ ticks = {}, now = Date.now() } = {}) {
      const nowSec = Math.floor(now / 1000);
      const add = new Map(); // "day\u0000kind" -> sec
      const addDir = new Map(); // "day\u0000dir" -> sec: AI CLI time per section folder (not shells)
      for (const [tab, t] of Object.entries(ticks)) {
        if (!t || !Array.isArray(t.secs)) continue;
        const kind = String(t.kind || 'shell').slice(0, 32);
        const dir = kind !== 'shell' && typeof t.dir === 'string' && t.dir ? t.dir.slice(0, 1024) : '';
        let s = seen.get(tab); if (!s) seen.set(tab, s = new Set());
        for (const sec of t.secs) {
          if (!Number.isInteger(sec) || sec > nowSec + 5 || sec < nowSec - TICK_MEMORY || s.has(sec)) continue;
          s.add(sec);
          const k = localDay(sec * 1000) + '\u0000' + kind;
          add.set(k, (add.get(k) || 0) + 1);
          if (dir) { const kd = localDay(sec * 1000) + '\u0000' + dir; addDir.set(kd, (addDir.get(kd) || 0) + 1); }
        }
      }
      for (const [tab, s] of seen) { for (const sec of s) if (sec < nowSec - TICK_MEMORY) s.delete(sec); if (!s.size) seen.delete(tab); }
      if (add.size) tx(() => {
        for (const [k, n] of add) { const [day, kind] = k.split('\u0000'); q.add.run(day, kind, n); }
        for (const [k, n] of addDir) { const [day, dir] = k.split('\u0000'); q.addSec.run(day, dir, n); }
      });
      return { day: localDay(now), sec: dayTotals(localDay(now)) };
    },

    // {day: {kind: sec}} for the last `days` days including today.
    timeHistory(days = 30, now = Date.now()) {
      const from = localDay(now - (days - 1) * 86400000);
      const out = {};
      for (const r of q.since.all(from)) (out[r.day] ||= {})[r.kind] = r.sec;
      return out;
    },

    // {dir: {tot, tod}}: AI CLI running time per section folder over the last `days` days, and today.
    sectionTime(days = 30, now = Date.now()) {
      const today = localDay(now), out = {};
      for (const r of q.secSince.all(localDay(now - (days - 1) * 86400000))) {
        const o = (out[r.dir] ||= { tot: 0, tod: 0 });
        o.tot += r.sec; if (r.day === today) o.tod += r.sec;
      }
      return out;
    },

    resetDay(day = localDay(Date.now())) { tx(() => { q.clearDay.run(day); q.clearSecDay.run(day); }); return { day, sec: {} }; },

    // Pages of the sections (dir: the folder of the tab that showed it). One of the same title in the
    // same folder is replaced. Returns its id.
    putDoc: ({ dir, title, html }, now = Date.now()) => q.putDoc.get(dir, title, html, now).id,
    docs: () => q.docs.all().map(d => ({ ...d, refresh: JSON.parse(d.refresh) })),
    // How a page is built again (page-refresh.js).
    setRefresh(id, value) { q.setRefresh.run(JSON.stringify(value), id); },
    doc: id => q.doc.get(id) || null,
    removeDocs(ids) { tx(() => { for (const id of ids) q.removeDoc.run(id); }); },

    close() { db.close(); },
  };
}

function localDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

module.exports = { openStore, dataDir, adoptHearthData, localDay };
