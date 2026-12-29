// Access from another computer through a Cloudflare Tunnel: a listener of its own on this machine,
// which cloudflared connects to the public host name. Everything that comes through it needs a
// passkey login (server-auth.js), whatever is set up at Cloudflare; the first passkey is registered
// through a setup link shown on this computer.
const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');
const { createAuth } = require('./auth');
const { createGate } = require('./server-auth');

const DEFAULT_PORT = 4457;
const RESTART_AFTER = 10000;
const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** cloudflared: GLARING_CLOUDFLARED, its install folder on Windows, else the PATH. '' when missing. */
function findCloudflared({ env = process.env, platform = process.platform, exists = fs.existsSync } = {}) {
  if (env.GLARING_CLOUDFLARED) return exists(env.GLARING_CLOUDFLARED) ? env.GLARING_CLOUDFLARED : '';
  const win = platform === 'win32', name = win ? 'cloudflared.exe' : 'cloudflared', p = win ? path.win32 : path.posix;
  const dirs = String(env.PATH || env.Path || '').split(win ? ';' : ':').filter(Boolean);
  if (win) for (const root of [env['ProgramFiles(x86)'], env.ProgramFiles]) if (root) dirs.push(p.join(root, 'cloudflared'));
  return dirs.map(d => p.join(d, name)).find(f => exists(f)) || '';
}

/**
 * file: where the settings are kept (hostname, token, port, on). store(): the database (logins).
 * serve(port, {gate, hosts}): opens a listener of this server, resolves it (with closeAll()).
 * onRevoked(), onRemoved(), hookToken(req): see server-auth.js. before(): awaited before looking
 * for cloudflared (the desktop app reads the PATH again).
 */
function createTunnel({ file, store, serve, onRevoked, onRemoved, hookToken, before = async () => {}, find = findCloudflared, spawn = childProcess.spawn }) {
  let listener = null, child = null, auth = null, retry = null;
  let connected = false, installed = true, error = '';
  // on/off one after the other, not into each other.
  let changing = Promise.resolve();
  const queue = fn => (changing = changing.then(fn, fn));

  const load = () => {
    let s = {};
    try { s = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
    return { on: !!s.on, hostname: String(s.hostname || ''), token: String(s.token || ''), port: Number(s.port) || DEFAULT_PORT };
  };
  const save = s => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(s, null, 2) + '\n', { mode: 0o600 });
  };
  const authFor = hostname => {
    if (auth?.host !== hostname) auth = createAuth({ store: store(), url: 'https://' + hostname });
    return auth;
  };

  // The token never leaves this computer's file: the UI only learns that there is one.
  function status() {
    const s = load(), a = s.hostname ? authFor(s.hostname) : null;
    return {
      on: s.on, hostname: s.hostname, port: s.port, hasToken: !!s.token,
      running: !!child, connected, installed, error,
      passkeys: a ? a.passkeys().length : 0,
    };
  }

  function stopChild() {
    clearTimeout(retry);
    const c = child;
    child = null;
    connected = false;
    if (c) c.kill();
  }

  async function startChild() {
    clearTimeout(retry);
    await before();
    const s = load(), bin = find();
    installed = !!bin;
    if (!bin || !listener || child) return;
    let last = '';
    // The token goes in the environment: a command line can be read by other programs.
    const c = spawn(bin, ['tunnel', '--no-autoupdate', 'run'], { env: { ...process.env, TUNNEL_TOKEN: s.token }, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    child = c;
    c.stderr.on('data', d => {
      for (const line of String(d).split(/\r?\n/).filter(Boolean)) {
        if (/Registered tunnel connection/.test(line)) { connected = true; error = ''; }
        if (/\b(ERR|error)\b/i.test(line)) last = line.split(s.token).join('…').slice(0, 300);
      }
    });
    const ended = why => {
      if (child !== c) return;
      child = null;
      connected = false;
      error = last || why;
      retry = setTimeout(startChild, RESTART_AFTER);
      retry.unref?.();
    };
    c.on('error', e => ended(e.message));
    c.on('exit', code => ended(`cloudflared ended (${code})`));
  }

  async function close() {
    stopChild();
    const l = listener;
    listener = null;
    if (l) await l.closeAll();
  }

  async function open() {
    await close();
    error = '';
    const s = load();
    if (!s.on || !s.hostname || !s.token) return;
    const a = authFor(s.hostname);
    const gate = createGate({ auth: a, hookToken, onRevoked, onRemoved });
    try { listener = await serve(s.port, { gate, hosts: [s.hostname] }); }
    catch (e) { error = e.code === 'EADDRINUSE' ? `Port ${s.port} is already in use` : e.message; return; }
    await startChild();
  }

  /** hostname, token and port as entered; what is left out stays. */
  function configure({ hostname, token, port } = {}) {
    return queue(async () => {
      const s = load();
      if (hostname !== undefined) {
        const h = String(hostname).trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/+$/, '');
        if (h && !HOSTNAME.test(h)) throw new Error('Enter a host name, e.g. pc.example.ch');
        s.hostname = h;
      }
      if (token) {
        // Also the whole command Cloudflare shows ("cloudflared service install eyJ…").
        const found = /eyJ[A-Za-z0-9_=-]{20,}/.exec(String(token));
        if (!found) throw new Error('This is not a tunnel token');
        s.token = found[0];
      }
      if (port !== undefined) {
        const p = Number(port);
        if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error('Not a port');
        s.port = p;
      }
      save(s);
      if (s.on) await open();
      return status();
    });
  }

  function set(on) {
    return queue(async () => {
      const s = load();
      if (on && !(s.hostname && s.token)) throw new Error('Enter the host name and the tunnel token first');
      save({ ...s, on: !!on });
      await open();
      return status();
    });
  }

  function setupLink() {
    const s = load();
    if (!s.hostname) throw new Error('Enter the host name first');
    return { ...status(), link: authFor(s.hostname).createSetupLink().url };
  }

  // A link that got into the wrong hands, or is not needed any more.
  function revokeLinks() {
    const s = load();
    if (s.hostname) authFor(s.hostname).revokeSetupLinks();
    return status();
  }

  // Everybody logged in through the tunnel is out, and no passkey opens it any more.
  function forget() {
    const s = load();
    if (s.hostname) {
      const a = authFor(s.hostname);
      for (const p of a.passkeys()) a.removePasskey(p.id);
      for (const x of a.sessions()) a.revokeSession(x.id);
      onRevoked();
      onRemoved();
    }
    return status();
  }

  return {
    status,
    configure,
    set,
    setupLink,
    revokeLinks,
    forget,
    restore: () => queue(open),
    /** Ends cloudflared, at once: also called while the process exits. */
    stop: stopChild,
    close: () => queue(close),
  };
}

module.exports = { createTunnel, findCloudflared, DEFAULT_PORT };
