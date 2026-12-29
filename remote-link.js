// Paired Glaring servers (server-auth.js), seen from this Glaring. Pairing gives a token, which stays
// here: a server's UI is shown through a proxy with a port of its own on this machine, which adds the
// token to each request. Another port is another origin, so what a server sends can neither read this
// Glaring's pages nor reach its terminals, nor those of another paired server. Each proxy answers only
// a browser that has its key, which the UI gets from this Glaring.
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { publicUrl } = require('./auth');
const { hostAllowed } = require('./hosts');
const { createSsh, parseTarget } = require('./ssh-link');

const POLL = 2000;
const CHECK_AGE = 60 * 1000;
const PAIR_TTL = 10 * 60 * 1000;
const LOG_MAX = 4000;
// SSH: how long until the next try, and which failures are tried again by themselves. The others
// (host key, key refused, something missing there) wait for the user: retrying changes nothing.
const RETRY = [2000, 5000, 10000, 30000, 60000];
const TRANSIENT = new Set(['unreachable', 'closed', 'forward', 'server-stopped']);
// Only between this Glaring and the browser, or set anew for the server.
const NOT_FORWARDED = ['cookie', 'host', 'origin', 'referer', 'connection', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto'];

const compareVersions = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });

/**
 * file: where the pairings are kept (per server: address, token, port and key of its proxy; over SSH
 * also the ssh target, and url is what the server calls itself). version: of this Glaring.
 */
function createRemoteLink({ file, version, name = os.hostname(), pollEvery = POLL, ssh = createSsh({ version }), retry = RETRY }) {
  const links = new Map(); // id -> {state, error, detail, tunnel, timer, tries, run} of an SSH server
  const proxies = new Map(); // id -> {server, sockets}
  const states = new Map(); // id -> {checked, update}
  let pairing = null; // {url, code, id, expires, timer}
  let error = '';

  // {servers: [{id, url, token, key, port, expired}]}. Up to 2.0 the file held one server without a
  // list: it keeps its token, port and key, and gets the id the UI remembers as "shown" ('1').
  function load() {
    let j;
    try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; }
    if (Array.isArray(j?.servers)) return j.servers;
    return j?.url ? [{ id: '1', ...j }] : [];
  }
  function save(servers) {
    if (!servers.length) return fs.rmSync(file, { force: true });
    fs.writeFileSync(file, JSON.stringify({ servers }, null, 2) + '\n', { mode: 0o600 });
  }
  const find = id => load().find(s => s.id === id);
  const replace = s => save(load().map(x => (x.id === s.id ? s : x)));
  const stateOf = id => {
    if (!states.has(id)) states.set(id, { checked: { at: 0, reachable: false, version: '' }, update: { state: '', log: '' } });
    return states.get(id);
  };
  // The name of the server's login cookie (server-auth.js).
  const loginCookie = s => `${s.url.startsWith('https:') ? '__Host-hearth_s' : 'hearth_s'}=${s.token}`;

  // Where requests for a server go, and what it is called in them. Over SSH that is the forwarded
  // port, and nothing at all while the forward is down: another program may have taken that port.
  function endpoint({ id, url, ssh: target }) {
    const u = new URL(url);
    if (!target) return { protocol: u.protocol, hostname: u.hostname, port: u.port || undefined, host: u.host, origin: u.origin };
    const port = links.get(id)?.tunnel?.port;
    return port ? { protocol: 'http:', hostname: '127.0.0.1', port, host: u.host, origin: u.origin } : null;
  }
  const libOf = protocol => (protocol === 'https:' ? https : http);

  // One request to the server (s: {url, id, ssh}), with the token when paired. Resolves {status, headers, text}.
  function ask(s, path, { method = 'GET', body, token, timeout = 15000 } = {}) {
    return new Promise((resolve, reject) => {
      const to = endpoint(s);
      if (!to) return reject(new Error('Not connected'));
      const data = body === undefined ? null : JSON.stringify(body);
      const req = libOf(to.protocol).request({
        protocol: to.protocol, hostname: to.hostname, port: to.port, path, method,
        headers: {
          host: to.host,
          ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), 'x-gv': '1' } : {}),
          ...(token ? { cookie: loginCookie({ url: s.url, token }) } : {}),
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
  function expire(id) {
    const s = find(id);
    if (!s?.token) return;
    const { token, key, ...rest } = s;
    replace({ ...rest, expired: true });
    close(id);
    disconnect(id);
  }

  // ---- the proxy ----
  const keyCookie = s => `hearth_link_${s.port}`;
  const hasKey = (req, s) => (req.headers.cookie || '').split(/;\s*/).includes(`${keyCookie(s)}=${s.key}`);
  // Loopback names only (DNS rebinding), and only requests of the proxy's own pages. Another port is
  // the same site, so the key's cookie goes along with requests of another paired server's page: apart
  // from loading the frame, the browser must say it is the same origin (or say nothing).
  const local = req => hostAllowed(req.headers.host) && (!req.headers.origin || req.headers.origin === 'http://' + req.headers.host)
    && (req.headers['sec-fetch-site'] !== 'same-site' || req.headers['sec-fetch-mode'] === 'navigate');

  function forward(req, s, extra = {}) {
    const to = endpoint(s);
    if (!to) return null;
    const headers = { ...req.headers };
    for (const h of NOT_FORWARDED) delete headers[h];
    return {
      lib: libOf(to.protocol),
      options: {
        protocol: to.protocol, hostname: to.hostname, port: to.port,
        method: req.method, path: req.url,
        headers: { ...headers, host: to.host, cookie: loginCookie(s), ...(req.headers.origin ? { origin: to.origin } : {}), ...extra },
      },
    };
  }

  function page(res, code, text) {
    res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(`<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;background:#1e1e1e;color:#ccc;padding:24px">${text}`);
  }

  function handle(id, req, res) {
    const s = find(id);
    if (!s?.token || !local(req)) return page(res, 403, 'Glaring: no access');
    const url = new URL(req.url, 'http://localhost');
    // First load: the key from the address becomes a cookie, and the address loses it.
    if (req.method === 'GET' && url.searchParams.get('k') === s.key) {
      url.searchParams.delete('k');
      res.writeHead(302, { Location: url.pathname + url.search, 'Set-Cookie': `${keyCookie(s)}=${s.key}; Path=/; HttpOnly; SameSite=Strict`, 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (!hasKey(req, s)) return page(res, 403, 'Glaring: no access');
    const to = forward(req, s);
    if (!to) return page(res, 502, 'The server is not reachable: the SSH connection is down');
    const { lib, options } = to;
    const up = lib.request(options, answer => {
      const headers = { ...answer.headers };
      if (answer.statusCode === 401 || (answer.statusCode === 302 && String(headers.location).startsWith('/login'))) {
        answer.resume();
        expire(id);
        return page(res, 401, 'The pairing with this server has ended. Pair again in the settings.');
      }
      // The server keeps its page out of frames; here this Glaring's window is the one frame.
      delete headers['set-cookie'];
      // It would clear the cookies of every port of this host, this Glaring's too.
      delete headers['clear-site-data'];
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
  function upgrade(id, req, socket, head) {
    const s = find(id);
    const to = s?.token && local(req) && hasKey(req, s) && forward(req, s, { connection: 'Upgrade' });
    if (!to) return socket.destroy();
    const { lib, options } = to;
    const up = lib.request(options);
    socket.on('error', () => up.destroy());
    up.on('upgrade', (answer, remote, remoteHead) => {
      const sockets = proxies.get(id)?.sockets;
      if (!sockets) { remote.destroy(); return socket.destroy(); }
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

  function close(id) {
    const p = proxies.get(id);
    if (!p) return;
    proxies.delete(id);
    for (const s of p.sockets) s.destroy();
    p.server.close();
    p.server.closeAllConnections();
  }

  // The same port as before when it is free: the server's UI keeps what it stored in the browser.
  // Never the port of another paired server: its page would then be of the same origin.
  async function open(id) {
    if (proxies.has(id) || !find(id)?.token) return;
    const sockets = new Set();
    const listen = port => new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => handle(id, req, res));
      srv.on('upgrade', (req, socket, head) => upgrade(id, req, socket, head));
      srv.on('connection', x => { sockets.add(x); x.on('close', () => sockets.delete(x)); });
      srv.once('error', reject);
      srv.listen(port, '127.0.0.1', () => { srv.off('error', reject); resolve(srv); });
    });
    const taken = () => new Set(load().filter(x => x.id !== id).map(x => x.port));
    const wanted = find(id).port;
    let srv = await listen(wanted && !taken().has(wanted) ? wanted : 0).catch(() => listen(0));
    while (taken().has(srv.address().port)) {
      const other = await listen(0);
      srv.close();
      srv = other;
    }
    const s = find(id);
    if (proxies.has(id) || !s?.token) return srv.close();
    proxies.set(id, { server: srv, sockets });
    replace({ ...s, port: srv.address().port });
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
    try { answer = json(await ask({ url: p.url }, '/auth/pair/poll', { method: 'POST', body: { id: p.id } })); error = ''; }
    catch (e) { error = e.message; }
    if (pairing !== p) return;
    if (answer.token) {
      pairing = null;
      // A server paired before keeps its place and port, with a new token and key.
      const servers = load(), at = servers.findIndex(x => !x.ssh && x.url === p.url), old = servers[at];
      const s = { id: old?.id || crypto.randomBytes(6).toString('hex'), url: p.url, token: answer.token, key: crypto.randomBytes(24).toString('base64url'), port: old?.port };
      if (old) servers[at] = s; else servers.push(s);
      save(servers);
      states.delete(s.id);
      // The login it replaces must not stay in the server's list.
      if (old?.token && old.token !== s.token) logout(old);
      await open(s.id);
      await check(s.id);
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
    const answer = await ask({ url }, '/auth/pair/start', { method: 'POST', body: { label: `Glaring (${name})` } });
    // A server from before pairing asks for a login here.
    if (answer.status === 401) throw new Error('This server cannot be paired yet: update it first (glaring update)');
    const r = json(answer);
    if (!r.id || !r.code) throw new Error('This server cannot be paired');
    const p = { url, id: r.id, code: r.code, expires: Date.now() + PAIR_TTL };
    pairing = p;
    p.timer = setTimeout(() => poll(p), pollEvery).unref();
    return status();
  }

  // Takes the token out of the server's list too; without a connection it expires there.
  const logout = s => ask(s, '/auth/logout', { method: 'POST', body: {}, token: s.token }).catch(() => {});

  async function forget(id) {
    const s = find(id);
    if (!s) return status();
    if (!s.ssh && pairing?.url === s.url) cancel();
    close(id);
    states.delete(id);
    save(load().filter(x => x.id !== id));
    error = '';
    // Over SSH the logout needs the forward, which ends after it. What runs there keeps running.
    if (s.token) await logout(s);
    disconnect(id);
    links.delete(id);
    return status();
  }

  // ---- servers reached over SSH (ssh-link.js) ----
  function linkOf(id) {
    if (!links.has(id)) links.set(id, { state: '', error: '', detail: '', tunnel: null, timer: null, tries: 0, run: 0 });
    return links.get(id);
  }

  // Ends the forward, and what is being tried; the entry and the server on the target stay.
  function disconnect(id) {
    const link = links.get(id);
    if (!link) return;
    link.run++;
    clearTimeout(link.timer);
    link.tunnel?.close();
    Object.assign(link, { tunnel: null, state: '', error: '', detail: '' });
  }

  function failed(id, link, e) {
    link.tunnel = null;
    clearTimeout(link.timer);
    Object.assign(link, { state: 'error', error: e.code && e.detail !== undefined ? e.code : 'failed', detail: e.detail ?? e.message });
    const state = stateOf(id);
    state.checked = { ...state.checked, at: Date.now(), reachable: false };
    if (state.update.state === 'running') state.update = { state: 'failed', log: e.message };
    if (TRANSIENT.has(link.error)) {
      link.timer = setTimeout(() => connect(id), retry[Math.min(link.tries++, retry.length - 1)]);
      link.timer.unref();
    }
  }

  // Makes sure the server runs, forwards to it and pairs when there is no token.
  // pairAgain: the user asked, so an ended pairing is made anew. upgrade: see ssh.ensure.
  async function connect(id, { upgrade = false, pairAgain = false } = {}) {
    let s = find(id);
    if (!s?.ssh || (s.expired && !pairAgain)) return;
    disconnect(id);
    const link = linkOf(id), run = link.run;
    const stale = () => link.run !== run || !find(id);
    link.state = 'connecting';
    try {
      const info = await ssh.ensure(s.ssh, { upgrade, allowRoot: !!s.root, onStep: step => { if (!stale()) link.state = step; } });
      if (stale()) return;
      const tunnel = await ssh.tunnel(s.ssh, info);
      if (stale()) return tunnel.close();
      link.tunnel = tunnel;
      tunnel.closed.then(why => {
        if (link.tunnel !== tunnel) return;
        failed(id, link, why);
      });
      s = { ...find(id), url: info.origin, mode: info.mode };
      replace(s);
      if (!s.token) {
        link.state = 'pairing';
        const code = await ssh.pairCode(s.ssh, info);
        if (stale()) return;
        const answer = json(await ask(s, '/auth/pair/redeem', { method: 'POST', body: { code, label: `Glaring (${name}, SSH)` } }));
        if (!answer.token) throw new Error('The server did not pair');
        const { expired, ...entry } = find(id);
        replace({ ...entry, token: answer.token, key: crypto.randomBytes(24).toString('base64url') });
      }
      await open(id);
      await check(id);
      if (stale() || link.tunnel !== tunnel) return;
      if (upgrade) stateOf(id).update = { state: 'done', log: '' };
      Object.assign(link, { state: 'up', error: '', detail: '', tries: 0 });
    } catch (e) {
      // The forward that ended has said so itself.
      if (stale() || link.state === 'error') return;
      link.tunnel?.close();
      failed(id, link, e);
    }
  }

  /** Adds a machine by its ssh target (user@host or a name of the ssh config) and connects. */
  function addSsh(address) {
    let target;
    try { target = parseTarget(address); }
    catch { throw new Error('Enter user@host or a name from your SSH config'); }
    const servers = load();
    let s = servers.find(x => x.ssh === target);
    if (!s) {
      s = { id: crypto.randomBytes(6).toString('hex'), ssh: target, url: 'http://localhost' };
      save([...servers, s]);
    }
    linkOf(s.id).tries = 0;
    connect(s.id, { pairAgain: true });
    return status();
  }

  function reconnect(id) {
    if (find(id)?.ssh) {
      linkOf(id).tries = 0;
      connect(id, { pairAgain: true });
    }
    return status();
  }

  // The user confirmed the warning: Glaring may be installed for root on this machine.
  function allowRoot(id) {
    const s = find(id);
    if (s?.ssh) replace({ ...s, root: true });
    return reconnect(id);
  }

  // ---- the servers' state ----
  async function check(id) {
    const s = find(id);
    if (!s?.token) return;
    const state = stateOf(id);
    try {
      const r = await ask(s, '/api/settings', { token: s.token, timeout: 8000 });
      if (r.status === 401) return expire(id);
      state.checked = { at: Date.now(), reachable: true, version: String(json(r).env?.version || '') };
    } catch { state.checked = { at: Date.now(), reachable: false, version: state.checked.version }; }
  }

  // `glaring update` on the server: it installs this version and restarts, which ends its terminals.
  async function updateServer(id) {
    const s = find(id);
    if (!s?.token || stateOf(id).update.state === 'running') return status();
    const state = stateOf(id);
    state.update = { state: 'running', log: '' };
    // Installed over SSH by a Glaring: replaced the same way, with this one's files.
    if (s.ssh && s.mode !== 'system') {
      connect(id, { upgrade: true });
      return status();
    }
    const end = (result, log) => { state.update = { state: result, log: log.slice(-LOG_MAX) }; state.checked.at = 0; };
    ask(s, '/api/exec', { method: 'POST', body: { cmd: `$(command -v glaring || command -v hearth) update --ref v${version}` }, token: s.token, timeout: 0 }).then(r => {
      // The command's own exit code is the last line when it failed (server.js, /api/exec).
      end(r.status !== 200 || /\n\[(exit \d+|error: [^\]]*)\]\s*$/.test(r.text) ? 'failed' : 'done', r.text);
    }, e => {
      // The restart at the end of update.sh takes the connection with it.
      end(/^Restarting$/m.test(e.text || '') ? 'done' : 'failed', `${e.text || ''}\n${e.message}`);
    });
    return status();
  }

  function describe(s, refresh) {
    const state = stateOf(s.id);
    if (s.token && (refresh || Date.now() - state.checked.at > CHECK_AGE)) {
      state.checked.at = Date.now();
      check(s.id);
    }
    const { checked, update } = state;
    const newer = checked.version ? compareVersions(version, checked.version) : 0;
    const proxy = proxies.get(s.id);
    const link = s.ssh ? linkOf(s.id) : null;
    return {
      id: s.id,
      url: s.url,
      paired: !!s.token,
      expired: !!s.expired,
      // Where the UI loads the server's page from, on the host name it was opened with.
      port: proxy ? proxy.server.address().port : 0,
      key: proxy ? s.key : '',
      reachable: checked.reachable,
      serverVersion: checked.version,
      // 'server': it is behind and can be updated from here; 'local': this Glaring is behind.
      behind: newer > 0 ? 'server' : newer < 0 ? 'local' : '',
      update,
      ssh: link ? { target: s.ssh, state: link.state, error: link.error, detail: link.detail } : null,
    };
  }

  function status(refresh = false) {
    return {
      servers: load().map(s => describe(s, refresh)),
      pairing: pairing ? { code: pairing.code, url: pairing.url + '/pair' } : null,
      error,
      version,
    };
  }

  return {
    /** A server's page is being served: this Glaring keeps itself out of its frames. */
    active: () => proxies.size > 0,
    status,
    pair,
    cancel,
    forget,
    update: updateServer,
    addSsh,
    reconnect,
    allowRoot,
    // SSH connects in the background: a machine that is off must not hold up the start.
    restore: () => Promise.all(load().map(s => open(s.id).then(() => (s.ssh ? void connect(s.id) : check(s.id))).catch(e => { error = e.message; }))),
    close() {
      cancel();
      for (const id of [...links.keys()]) disconnect(id);
      ssh.close();
      for (const id of [...proxies.keys()]) close(id);
    },
  };
}

module.exports = { createRemoteLink };
