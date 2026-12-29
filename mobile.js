// Phone access: a second listener for the local network, off unless switched on in the settings.
// It can only list the open tabs, read them, type into them and attach images, for a paired phone:
// the phone enters a short code shown on the computer and gets a token of its own.
// On the computer it is plain http: meant for a network you trust, not for the internet.
// On a remote server (GLARING_PUBLIC_URL) there is no listener of its own: the server hands the paths
// under /m/ to handle(), behind its https. The pairing takes the place of the passkey login there,
// and the code to pair is only shown to somebody who is logged in.
// A computer with a Cloudflare Tunnel (tunnel.js) serves /m/ through it in the same way, while phone
// access is on; the code is shown on the computer only.
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');

const DEFAULT_PORT = 4456;
const CODE_TTL = 5 * 60 * 1000;
const CODE_TRIES = 5;
const DAY = 24 * 3600 * 1000;
const DEVICE_IDLE = 30 * DAY; // like a login of the remote server
const MAX_DEVICES = 10;
const MAX_TEXT = 20000;
const MAX_IMAGES = 4;
const MAX_UPLOAD = 12e6; // characters of a request with images; the page scales them down before
const PAGE = path.join(__dirname, 'mobile', 'index.html');

const hash = token => crypto.createHash('sha256').update(String(token)).digest('hex');
const KEYS = { esc: '\x1b', enter: '\r', tab: '\t', shifttab: '\x1b[Z', up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', ctrlc: '\x03' };
const MAX_TYPED = 1000; // characters of one request from the phone's keyboard

/** IPv4 addresses of this computer that a phone in the same network could use. */
function lanAddresses(interfaces = os.networkInterfaces()) {
  const all = Object.entries(interfaces).flatMap(([name, list]) => (list || []).filter(a => a.family === 'IPv4' && !a.internal).map(a => ({ name, ip: a.address })));
  // Adapters of virtual machines and containers last.
  const virtual = a => /vethernet|wsl|hyper-v|virtual|vmware|docker|podman|^br-|^veth/i.test(a.name);
  return all.sort((a, b) => virtual(a) - virtual(b)).map(a => a.ip);
}

// Only addresses as such and this computer's name: a web page whose domain was pointed here
// (DNS rebinding) is not answered.
function hostOk(header, names) {
  const host = String(header || '').toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return !!net.isIP(host) || host === 'localhost' || names.includes(host);
}

/**
 * file: where the state is kept (on, port, hashes of the tokens).
 * tabs(): the saved tabs. sessions: pty-sessions.js (peek, mirror, write).
 * remote: the public address of a remote server ('' on a computer).
 */
function createMobile({ file, tabs, sessions, now = Date.now, host = '0.0.0.0', remote = '', tmp = os.tmpdir() }) {
  let server = null, error = '', pairing = null, changing = Promise.resolve();
  const sockets = new Set();

  const load = () => {
    let s = {};
    try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
    return { on: !!s.on, port: Number(s.port) || DEFAULT_PORT, devices: Array.isArray(s.devices) ? s.devices : [] };
  };
  const save = s => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(s, null, 2) + '\n', { mode: 0o600 });
  };

  function status() {
    const s = load();
    if (pairing && pairing.expires <= now()) pairing = null;
    const port = server ? server.address().port : s.port;
    const on = remote ? s.on : !!server;
    const addresses = !on ? [] : remote ? [remote] : lanAddresses().map(ip => `${ip}:${port}`);
    return { on, port: s.port, error, devices: s.devices.length, code: pairing?.code || '', addresses };
  }

  async function close() {
    if (!server) return;
    const srv = server;
    server = null;
    await new Promise(r => { srv.close(() => r()); for (const s of sockets) s.destroy(); });
  }

  async function open(port) {
    error = '';
    const srv = http.createServer((req, res) => handle(req, res).catch(() => res.destroy()));
    srv.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
    try {
      await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(port, host, resolve); });
      server = srv;
    } catch (e) { error = e.code === 'EADDRINUSE' ? `Port ${port} is already in use` : e.message; }
  }

  // One change at a time: two switches in a row must not open two listeners.
  const queued = fn => (changing = changing.then(fn, fn));

  const set = (on, port) => queued(async () => {
    const s = load();
    const next = Number(port) || s.port;
    if (server && (!on || next !== s.port)) await close();
    save({ ...s, on: !!on, port: next });
    if (on && !server && !remote) await open(next);
    if (!on) { pairing = null; error = ''; }
    return status();
  });

  /** At the server's start: open again what was on. */
  const restore = () => queued(async () => { const s = load(); if (s.on && !server && !remote) await open(s.port); });

  function startPairing() {
    if (status().on) pairing = { code: String(crypto.randomInt(0, 1e6)).padStart(6, '0'), expires: now() + CODE_TTL, tries: 0 };
    return status();
  }

  function forget() {
    pairing = null;
    save({ ...load(), devices: [] });
    return status();
  }

  function pair(code) {
    if (!pairing || pairing.expires <= now()) return null;
    if (String(code) !== pairing.code) {
      if (++pairing.tries >= CODE_TRIES) pairing = null;
      return null;
    }
    pairing = null;
    const token = crypto.randomBytes(32).toString('base64url');
    const s = load();
    save({ ...s, devices: [...s.devices, { hash: hash(token), used: now() }].slice(-MAX_DEVICES) });
    return token;
  }

  const known = req => {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1];
    if (!token) return false;
    const s = load(), device = s.devices.find(d => d.hash === hash(token));
    if (!device || now() - device.used > DEVICE_IDLE) return false;
    if (now() - device.used > DAY) { device.used = now(); save(s); }
    return true;
  };

  function tabList() {
    return tabs().map(t => {
      const live = sessions.peek(t.id);
      const dir = String(t.moved || t.cwd || '').replace(/[\\/]+$/, '');
      return {
        id: t.id,
        title: t.title || t.kind || t.shell || '',
        folder: dir.split(/[\\/]/).pop() || dir,
        dir,
        kind: t.kind || t.shell || '',
        running: !!live,
        state: live?.state || '',
        asking: !!live?.asking,
        since: live?.since || 0,
      };
    });
  }

  async function body(req, max = MAX_TEXT * 2) {
    let text = '';
    req.setEncoding('utf8');
    for await (const ch of req) if ((text += ch).length > max) throw new Error('Request too large');
    return JSON.parse(text || '{}') || {};
  }

  // Data URLs as {ext, bytes}, or null when one of them is not an image.
  function imagesOf(list) {
    if (list === undefined) return [];
    if (!Array.isArray(list) || list.length > MAX_IMAGES) return null;
    const images = list.map(url => {
      const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(typeof url === 'string' ? url : '');
      return m && { ext: m[1] === 'jpeg' ? 'jpg' : m[1], bytes: Buffer.from(m[2], 'base64') };
    });
    return images.every(Boolean) ? images : null;
  }

  // The text goes in as a paste, Enter a moment later: AI CLIs take an Enter that arrives with the
  // text as a new line of the prompt. An image goes in like one pasted on the computer: saved as a
  // file, its path pasted on its own, so the CLI takes it as an attachment.
  async function type(id, text, images = []) {
    const mirror = sessions.mirror(id);
    if (!mirror) return false;
    await mirror.read(); // the modes of everything received so far
    const clean = String(text ?? '').replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '').slice(0, MAX_TEXT);
    if (!clean && !images.length) return false;
    const paste = async (value, ms) => {
      sessions.write(id, mirror.bracketedPaste ? `\x1b[200~${value}\x1b[201~` : value.replace(/\n/g, '\r'));
      await new Promise(r => setTimeout(r, ms));
    };
    for (const { ext, bytes } of images) {
      const file = path.join(tmp, `gv-paste-${now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`);
      fs.writeFileSync(file, bytes, { mode: 0o600 });
      // Longer: the CLI reads the file before it takes the next input.
      await paste((file.includes(' ') ? `"${file}"` : file) + ' ', 500);
    }
    if (clean) await paste(clean, 200);
    return sessions.write(id, '\r');
  }

  // tunnel: the request came through the Cloudflare Tunnel.
  async function handle(req, res, { tunnel = false } = {}) {
    const reply = (code, value) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(value));
    };
    // A remote server and the tunnel have checked the host name themselves.
    if (!remote && !tunnel && !hostOk(req.headers.host, [os.hostname().toLowerCase(), os.hostname().toLowerCase() + '.local'])) return reply(403, { error: 'host not allowed' });
    if ((remote || tunnel) && !load().on) return reply(404, { error: 'phone access is off' });
    if (tunnel || remote.startsWith('https:')) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const url = new URL(req.url, 'http://localhost');
    // The page asks for everything relative to itself, so it works under /m/ and alone.
    if (url.pathname === '/m') { res.writeHead(302, { Location: '/m/' }); return res.end(); }
    const route = url.pathname.replace(/^\/m(?=\/)/, '');
    if (req.method === 'GET' && route === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'" });
      return res.end(fs.readFileSync(PAGE));
    }
    const pairingRequest = req.method === 'POST' && route === '/pair';
    // Checked before the body is read: only a paired phone may send a large one.
    const paired = !pairingRequest && known(req);
    let data = {};
    if (req.method === 'POST') { try { data = await body(req, paired && route === '/send' ? MAX_UPLOAD : undefined); } catch { return reply(400, { error: 'bad request' }); } }
    if (pairingRequest) {
      const token = pair(data.code);
      return token ? reply(200, { token }) : reply(403, { error: 'wrong or expired code' });
    }
    if (!paired) return reply(401, { error: 'not paired' });
    if (req.method === 'GET' && route === '/tabs') return reply(200, { host: os.hostname(), now: now(), tabs: tabList() });
    // Only tabs that are listed: nothing else can be reached by its id.
    const id = req.method === 'GET' ? url.searchParams.get('id') : String(data.id || '');
    if (!tabs().some(t => t.id === id)) return reply(404, { error: 'no such tab' });
    if (req.method === 'GET' && route === '/screen') {
      const mirror = sessions.mirror(id);
      if (!mirror) return reply(200, { running: false });
      if (+url.searchParams.get('rev') === mirror.rev) return reply(200, { running: true, rev: mirror.rev });
      return reply(200, { running: true, ...await mirror.read() });
    }
    if (req.method === 'POST' && route === '/send') {
      const images = imagesOf(data.images);
      if (!images) return reply(400, { error: 'not an image, or too many' });
      return await type(id, data.text, images) ? reply(200, { ok: true }) : reply(409, { error: 'not sent: the tab is not running' });
    }
    if (req.method === 'POST' && route === '/key') {
      let key = Object.hasOwn(KEYS, data.key) ? KEYS[data.key] : '';
      const mirror = key && sessions.mirror(id);
      // Full-screen programs ask for the other form of the arrow keys.
      if (mirror?.appCursor) key = key.replace('\x1b[', '\x1bO');
      return mirror && sessions.write(id, key) ? reply(200, { ok: true }) : reply(409, { error: 'not sent' });
    }
    // Typed on the phone's keyboard, as it is: Ctrl and Alt combinations included.
    if (req.method === 'POST' && route === '/type') {
      const typed = typeof data.data === 'string' ? data.data.slice(0, MAX_TYPED) : '';
      return typed && sessions.write(id, typed) ? reply(200, { ok: true }) : reply(409, { error: 'not sent' });
    }
    return reply(404, { error: 'not found' });
  }

  return { status, set, restore, close: () => queued(close), startPairing, forget, handle };
}

module.exports = { createMobile, lanAddresses, hostOk, DEFAULT_PORT };
