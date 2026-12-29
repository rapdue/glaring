// The gate of a Glaring server that is reachable over the network (GLARING_PUBLIC_URL): every request
// and every terminal needs a login (auth.js). The sender's address counts for nothing: behind a
// reverse proxy everything comes from this machine.
const OPEN_PAGES = new Set(['/login', '/setup', '/favicon.svg', '/robots.txt']);
const MAX_BODY = 64 * 1024;
const WINDOW = 10 * 60 * 1000;
const MAX_ATTEMPTS = 60; // /auth calls of one address without a login, per window

// hookToken(req): the request carries the token of Glaring's own terminals.
// onRevoked(): logins ended, open connections that used them must close.
// onRemoved(): a device or passkey was taken out of the list, maybe because somebody else had it.
function createGate({ auth, hookToken, onRevoked, onRemoved = () => {}, now = Date.now }) {
  const secure = auth.origin.startsWith('https:');
  // __Host-: no other subdomain can set it.
  const COOKIE = secure ? '__Host-hearth_s' : 'hearth_s';
  const attempts = new Map(); // address -> {n, since}

  const tokenOf = req => {
    for (const part of String(req.headers.cookie || '').split(/;\s*/)) if (part.startsWith(COOKIE + '=')) return part.slice(COOKIE.length + 1);
    return '';
  };
  const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  // Stricter than the check of a local server: only the public address itself.
  const originOk = req => !req.headers.origin || req.headers.origin === auth.origin;

  function reply(res, code, body, headers = {}) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  }

  function tooMany(req) {
    // The last entry of X-Forwarded-For is the one the proxy added itself.
    const address = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress || '';
    for (const [a, v] of attempts) if (now() - v.since > WINDOW) attempts.delete(a);
    const v = attempts.get(address) || { n: 0, since: now() };
    attempts.set(address, v);
    return ++v.n > MAX_ATTEMPTS;
  }

  async function body(req) {
    let text = '';
    req.setEncoding('utf8');
    for await (const ch of req) if ((text += ch).length > MAX_BODY) throw new Error('Request too large');
    return JSON.parse(text || '{}') || {};
  }

  async function authRoute(req, res, path) {
    const token = tokenOf(req), current = auth.session(token);
    if (req.method === 'GET') {
      if (path === '/auth/state') return reply(res, 200, { remote: true, loggedIn: !!current });
      if (path !== '/auth/devices') return reply(res, 404, { error: 'not found' });
      if (!current) return reply(res, 401, { error: 'Log in first' });
      return reply(res, 200, { paired: current.paired, passkeys: auth.passkeys(), sessions: auth.sessions().map(s => ({ ...s, current: s.id === current.id })) });
    }
    if (req.method !== 'POST' || req.headers['x-gv'] !== '1') return reply(res, 403, { error: 'forbidden' });
    if (!current && path !== '/auth/pair/poll' && tooMany(req)) return reply(res, 429, { error: 'Too many attempts, wait a few minutes' });
    const loggedIn = ({ token: t }) => reply(res, 200, { ok: true }, { 'Set-Cookie': cookie(t, 30 * 24 * 3600) });
    try {
      const p = await body(req);
      // Another Glaring has no login yet: it starts a pairing and asks whether it was approved. The
      // id it asks with cannot be guessed, so asking does not count as an attempt.
      if (path === '/auth/pair/start') return reply(res, 200, auth.startPairing(p.label));
      if (path === '/auth/pair/poll') return reply(res, 200, auth.pollPairing(p.id));
      // With a code made on this machine's command line (a Glaring that came over SSH).
      if (path === '/auth/pair/redeem') return reply(res, 200, auth.redeemPairCode(p.code, p.label));
      // A paired Glaring works in the terminals; who may log in is decided in a browser.
      if (current?.paired && ['/auth/register/options', '/auth/register', '/auth/devices/remove', '/auth/pair/approve'].includes(path))
        return reply(res, 403, { error: 'Not with a paired Glaring: open the server in a browser' });
      const label = String(req.headers['user-agent'] || '');
      switch (path) {
        case '/auth/setup': return reply(res, 200, { valid: auth.setupValid(p.setup) });
        case '/auth/register/options':
          if (!current && !auth.setupValid(p.setup)) return reply(res, 403, { error: 'The setup link is not valid (any more)' });
          return reply(res, 200, await auth.registrationOptions({ setup: p.setup, session: token }));
        case '/auth/register': {
          const session = await auth.register({ ceremony: p.ceremony, response: p.response, name: p.name || label, label });
          // Adding a passkey while logged in keeps the login that is there.
          if (!current) return loggedIn(session);
          auth.logout(session.token);
          return reply(res, 200, { ok: true });
        }
        case '/auth/login/options': return reply(res, 200, await auth.loginOptions());
        case '/auth/login': return loggedIn(await auth.login({ ceremony: p.ceremony, response: p.response, label }));
      }
      if (!current) return reply(res, 401, { error: 'Log in first' });
      if (path === '/auth/pair/approve') return reply(res, 200, { ok: true, name: auth.approvePairing(p.code, current) });
      if (path === '/auth/logout') {
        auth.logout(token);
        onRevoked();
        return reply(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
      }
      if (path === '/auth/devices/remove') {
        if (p.session) auth.revokeSession(String(p.session));
        if (p.passkey) auth.removePasskey(String(p.passkey));
        onRevoked();
        onRemoved();
        return reply(res, 200, { ok: true });
      }
      return reply(res, 404, { error: 'not found' });
    } catch (e) { return reply(res, path === '/auth/login' ? 401 : 400, { error: e.message }); }
  }

  return {
    tokenOf,
    valid: token => !!auth.session(token),

    /** true: the request has been answered here. */
    handle(req, res, url) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Referrer-Policy', 'no-referrer');
      if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      if (!originOk(req)) return reply(res, 403, { error: 'Glaring: origin not allowed' }), true;
      const path = url.pathname;
      if (path === '/api/agentstate' || path === '/api/mcp') {
        // Called by the CLIs in Glaring's terminals, directly: never through the proxy.
        if (hookToken(req) && !req.headers['x-forwarded-for']) return false;
        return reply(res, 403, { error: 'forbidden' }), true;
      }
      if (path.startsWith('/auth/')) { authRoute(req, res, path).catch(() => res.destroy()); return true; }
      if (OPEN_PAGES.has(path) || path.startsWith('/_app/')) return false;
      if (auth.session(tokenOf(req))) return false;
      if (path.startsWith('/api/')) return reply(res, 401, { error: 'Log in first' }), true;
      res.writeHead(302, { Location: path === '/pair' ? '/login?next=/pair' : '/login' });
      res.end();
      return true;
    },

    upgradeAllowed: req => originOk(req) && !!auth.session(tokenOf(req)),
  };
}

module.exports = { createGate };
