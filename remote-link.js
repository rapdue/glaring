// A paired Glaring server (server-auth.js), seen from this Glaring. Pairing gives a token, which stays
// here: the server's UI is shown through a proxy of its own port on this machine, which adds the token
// to each request. Another port is another origin, so what the server sends can neither read this
// Glaring's pages nor reach its terminals. The proxy answers only a browser that has its key, which the
// UI gets from this Glaring.
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { publicUrl } = require('./auth');
const { hostAllowed } = require('./hosts');

const POLL = 2000;
const CHECK_AGE = 60 * 1000;
const PAIR_TTL = 10 * 60 * 1000;
const LOG_MAX = 4000;
// Only between this Glaring and the browser, or set anew for the server.
const NOT_FORWARDED = ['cookie', 'host', 'origin', 'referer', 'connection', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto'];

const compareVersions = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });

/** file: where the pairing is kept (address, token, port and key of the proxy). version: of this Glaring. */
function createRemoteLink({ file, version, name = os.hostname(), pollEvery = POLL }) {
  let server = null, sockets = new Set();
  let pairing = null; // {url, code, id, expires, timer}
  let error = '';
  let checked = { at: 0, reachable: false, version: '' };
  let update = { state: '', log: '' };

  const load = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { return {}; } };
  const save = s => fs.writeFileSync(file, JSON.stringify(s, null, 2) + '\n', { mode: 0o600 });
  // The name of the server's login cookie (server-auth.js).
  const loginCookie = s => `${s.url.startsWith('https:') ? '__Host-hearth_s' : 'hearth_s'}=${s.token}`;

  // One request to the server, with the token when paired. Resolves {status, headers, text}.
  function ask(url, path, { method = 'GET', body, token, timeout = 15000 } = {}) {
    const target = new URL(path, url);
    const lib = target.protocol === 'https:' ? https : http;
    return new Promise((resolve, reject) => {
      const data = body === undefined ? null : JSON.stringify(body);
      const req = lib.request(target, {
        method,
        headers: {
          ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), 'x-gv': '1' } : {}),
          ...(token ? { cookie: loginCookie({ url, token }) } : {}),
        },
      }, res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', d => { text += d; if (text.length > 1 << 20) text = text.slice(-LOG_MAX); });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
        // What arrived before the connection broke off goes along (see updateServer).
        res.on('error', e => reject(Object.assign(e, { text })));
      });
      req.on('error', reject);
      if (timeout) req.setTimeout(timeout, () => req.destroy(new Error('The server does not answer')));
      req.end(data);
    });
  }
  const json = r => {
    let j;
    try { j = JSON.parse(r.text); } catch { throw new Error(`This is not a Glaring server (HTTP ${r.status})`); }
    if (r.status >= 400 || j.error) throw new Error(j.error || 'HTTP ' + r.status);
    return j;
  };

  // The server no longer knows the token: removed there, or unused for 30 days.
  function expire() {
    const s = load();
    if (!s.token) return;
    save({ url: s.url, port: s.port, expired: true });
    close();
  }

  // ---- the proxy ----
  const keyCookie = s => `hearth_link_${s.port}`;
  const hasKey = (req, s) => (req.headers.cookie || '').split(/;\s*/).includes(`${keyCookie(s)}=${s.key}`);
  // Loopback names only (DNS rebinding), and only requests of the proxy's own pages.
  const local = req => hostAllowed(req.headers.host) && (!req.headers.origin || req.headers.origin === 'http://' + req.headers.host);

  function forward(req, s, extra = {}) {
    const headers = { ...req.headers };
    for (const h of NOT_FORWARDED) delete headers[h];
    const target = new URL(s.url);
    return {
      lib: target.protocol === 'https:' ? https : http,
      options: {
        protocol: target.protocol, hostname: target.hostname, port: target.port || undefined,
        method: req.method, path: req.url,
        headers: { ...headers, host: target.host, cookie: loginCookie(s), ...(req.headers.origin ? { origin: target.origin } : {}), ...extra },
      },
    };
  }

  function page(res, code, text) {
    res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(`<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;background:#1e1e1e;color:#ccc;padding:24px">${text}`);
  }

  function handle(req, res) {
    const s = load();
    if (!s.token || !local(req)) return page(res, 403, 'Glaring: no access');
    const url = new URL(req.url, 'http://localhost');
    // First load: the key from the address becomes a cookie, and the address loses it.
    if (req.method === 'GET' && url.searchParams.get('k') === s.key) {
      url.searchParams.delete('k');
      res.writeHead(302, { Location: url.pathname + url.search, 'Set-Cookie': `${keyCookie(s)}=${s.key}; Path=/; HttpOnly; SameSite=Strict`, 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (!hasKey(req, s)) return page(res, 403, 'Glaring: no access');
    const { lib, options } = forward(req, s);
    const up = lib.request(options, answer => {
      const headers = { ...answer.headers };
      if (answer.statusCode === 401 || (answer.statusCode === 302 && String(headers.location).startsWith('/login'))) {
        answer.resume();
        expire();
        return page(res, 401, 'The pairing with this server has ended. Pair again in the settings.');
      }
      // The server keeps its page out of frames; here this Glaring's window is the one frame.
      delete headers['set-cookie'];
      delete headers['x-frame-options'];
      delete headers['strict-transport-security'];
      headers['content-security-policy'] = "frame-ancestors 'self' http://localhost:* http://127.0.0.1:*";
      res.writeHead(answer.statusCode, headers);
      answer.pipe(res);
    });
    up.on('error', e => { if (res.headersSent) res.destroy(); else page(res, 502, 'The server is not reachable: ' + e.code); });
    res.on('close', () => up.destroy());
    req.pipe(up);
  }

  // Terminals: the upgrade is passed on, then the two connections are joined.
  function upgrade(req, socket, head) {
    const s = load();
    if (!s.token || !local(req) || !hasKey(req, s)) return socket.destroy();
    const { lib, options } = forward(req, s, { connection: 'Upgrade' });
    const up = lib.request(options);
    socket.on('error', () => up.destroy());
    up.on('upgrade', (answer, remote, remoteHead) => {
      sockets.add(remote);
      const lines = [`HTTP/1.1 101 Switching Protocols`];
      for (let i = 0; i < answer.rawHeaders.length; i += 2) if (!/^set-cookie$/i.test(answer.rawHeaders[i])) lines.push(`${answer.rawHeaders[i]}: ${answer.rawHeaders[i + 1]}`);
      socket.write(lines.join('\r\n') + '\r\n\r\n');
      if (remoteHead.length) socket.write(remoteHead);
      if (head.length) remote.write(head);
      const end = () => { sockets.delete(remote); remote.destroy(); socket.destroy(); };
      for (const x of [socket, remote]) x.on('error', end).on('close', end);
      remote.pipe(socket).pipe(remote);
    });
    up.on('response', () => socket.destroy()); // refused
    up.on('error', () => socket.destroy());
    up.end();
  }

  function close() {
    const srv = server;
    server = null;
    for (const s of sockets) s.destroy();
    sockets = new Set();
    if (srv) { srv.close(); srv.closeAllConnections(); }
  }

  // The same port as before when it is free: the server's UI keeps what it stored in the browser.
  async function open() {
    if (server || !load().token) return;
    const listen = port => new Promise((resolve, reject) => {
      const srv = http.createServer(handle);
      srv.on('upgrade', upgrade);
      srv.on('connection', x => { sockets.add(x); x.on('close', () => sockets.delete(x)); });
      srv.once('error', reject);
      srv.listen(port, '127.0.0.1', () => { srv.off('error', reject); resolve(srv); });
    });
    const s = load();
    const srv = await listen(s.port || 0).catch(() => listen(0));
    if (server) return srv.close();
    server = srv;
    save({ ...load(), port: srv.address().port });
  }

  // ---- pairing ----
  function cancel() {
    if (pairing) clearTimeout(pairing.timer);
    pairing = null;
    return status();
  }

  async function poll(p) {
    if (pairing !== p) return;
    let answer = { waiting: true };
    try { answer = json(await ask(p.url, '/auth/pair/poll', { method: 'POST', body: { id: p.id } })); error = ''; }
    catch (e) { error = e.message; }
    if (pairing !== p) return;
    if (answer.token) {
      pairing = null;
      save({ url: p.url, token: answer.token, key: crypto.randomBytes(24).toString('base64url'), port: load().port });
      checked = { at: 0, reachable: false, version: '' };
      update = { state: '', log: '' };
      await open();
      await check();
    } else if (!answer.waiting || Date.now() > p.expires) {
      pairing = null;
      error = 'The code has expired';
    } else p.timer = setTimeout(() => poll(p), pollEvery).unref();
  }

  async function pair(address) {
    let text = String(address || '').trim();
    if (text && !text.includes('://')) text = 'https://' + text;
    let url;
    try { url = publicUrl(text).origin; }
    catch { throw new Error('Enter the address of your server, e.g. https://glaring.example.ch'); }
    cancel();
    error = '';
    const answer = await ask(url, '/auth/pair/start', { method: 'POST', body: { label: `Glaring (${name})` } });
    // A server from before pairing asks for a login here.
    if (answer.status === 401) throw new Error('This server cannot be paired yet: update it first (glaring update)');
    const r = json(answer);
    if (!r.id || !r.code) throw new Error('This server cannot be paired');
    const p = { url, id: r.id, code: r.code, expires: Date.now() + PAIR_TTL };
    pairing = p;
    p.timer = setTimeout(() => poll(p), pollEvery).unref();
    return status();
  }

  async function forget() {
    cancel();
    const s = load();
    close();
    fs.rmSync(file, { force: true });
    error = '';
    // Takes the token out of the server's list too; without a connection it expires there.
    if (s.token) await ask(s.url, '/auth/logout', { method: 'POST', body: {}, token: s.token }).catch(() => {});
    return status();
  }

  // ---- the server's state ----
  async function check() {
    const s = load();
    if (!s.token) return;
    try {
      const r = await ask(s.url, '/api/settings', { token: s.token, timeout: 8000 });
      if (r.status === 401) return expire();
      checked = { at: Date.now(), reachable: true, version: String(json(r).env?.version || '') };
    } catch { checked = { at: Date.now(), reachable: false, version: checked.version }; }
  }

  // `glaring update` on the server: it installs this version and restarts, which ends its terminals.
  async function updateServer() {
    const s = load();
    if (!s.token || update.state === 'running') return status();
    update = { state: 'running', log: '' };
    const end = (state, log) => { update = { state, log: log.slice(-LOG_MAX) }; checked.at = 0; };
    ask(s.url, '/api/exec', { method: 'POST', body: { cmd: `$(command -v glaring || command -v hearth) update --ref v${version}` }, token: s.token, timeout: 0 }).then(r => {
      // The command's own exit code is the last line when it failed (server.js, /api/exec).
      end(r.status !== 200 || /\n\[(exit \d+|error: [^\]]*)\]\s*$/.test(r.text) ? 'failed' : 'done', r.text);
    }, e => {
      // The restart at the end of update.sh takes the connection with it.
      end(/^Restarting$/m.test(e.text || '') ? 'done' : 'failed', `${e.text || ''}\n${e.message}`);
    });
    return status();
  }

  function status(refresh = false) {
    const s = load();
    if (s.token && (refresh || Date.now() - checked.at > CHECK_AGE)) {
      checked.at = Date.now();
      check();
    }
    const newer = checked.version ? compareVersions(version, checked.version) : 0;
    return {
      url: s.url || '',
      paired: !!s.token,
      expired: !!s.expired,
      // Where the UI loads the server's page from, on the host name it was opened with.
      port: server ? server.address().port : 0,
      key: server ? s.key : '',
      pairing: pairing ? { code: pairing.code, url: pairing.url + '/pair' } : null,
      error,
      reachable: checked.reachable,
      version,
      serverVersion: checked.version,
      // 'server': it is behind and can be updated from here; 'local': this Glaring is behind.
      behind: newer > 0 ? 'server' : newer < 0 ? 'local' : '',
      update,
    };
  }

  return {
    /** The server's page is being served: this Glaring keeps itself out of its frames. */
    active: () => !!server,
    status,
    pair,
    cancel,
    forget,
    check,
    update: updateServer,
    restore: () => open().then(check).catch(e => { error = e.message; }),
    close() { cancel(); close(); },
  };
}

module.exports = { createRemoteLink };
