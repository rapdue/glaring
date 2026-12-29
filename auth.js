// Login of a Glaring server that is reachable over the network (GLARING_PUBLIC_URL): passkeys only.
// The first passkey is registered through a setup link made on the server itself (over SSH), which
// is also the way back in when all passkeys are lost. Tokens are stored as hashes only.
const crypto = require('crypto');
const { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } = require('@simplewebauthn/server');

const SETUP_TTL = 15 * 60 * 1000;
const SESSION_IDLE = 30 * 24 * 3600 * 1000;
const CEREMONY_TTL = 5 * 60 * 1000;
// Pairing another Glaring: the code it shows is entered here by somebody who is logged in.
const PAIR_TTL = 10 * 60 * 1000;
const MAX_PAIRINGS = 5;
// A code made on the command line of the server (pair-code), used by the Glaring that asked for it.
const PAIR_CODE_TTL = 2 * 60 * 1000;
// No letters and digits that look alike.
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const cleanCode = code => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Logins can be started by anyone: the oldest open ones are dropped beyond this.
const MAX_CEREMONIES = 100;

const random = () => crypto.randomBytes(32).toString('base64url');
const hash = token => crypto.createHash('sha256').update(String(token || '')).digest('hex');

/**
 * {origin, rpID, host} of the address browsers use. Passkeys need HTTPS and a host name;
 * http is accepted for localhost, where browsers allow them without.
 */
function publicUrl(url) {
  const fail = why => { throw new Error(`GLARING_PUBLIC_URL ${why}: ${url || '(empty)'}`); };
  let u;
  try { u = new URL(url); } catch { fail('is not a URL'); }
  const host = u.hostname;
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && host === 'localhost'))) fail('must start with https://');
  if (host.startsWith('[') || /^[\d.]+$/.test(host)) fail('needs a host name, not an IP address');
  if (u.pathname !== '/' || u.search || u.hash) fail('must be an address without a path');
  return { origin: u.origin, rpID: host, host };
}

function createAuth({ store, url, now = Date.now }) {
  const { origin, rpID, host } = publicUrl(url);
  const db = store.auth;
  const ceremonies = new Map();

  function begin(ceremony) {
    for (const [id, c] of ceremonies) if (c.expires < now()) ceremonies.delete(id);
    while (ceremonies.size >= MAX_CEREMONIES) ceremonies.delete(ceremonies.keys().next().value);
    const id = random();
    ceremonies.set(id, { ...ceremony, expires: now() + CEREMONY_TTL });
    return id;
  }

  // Each challenge is answered once.
  function take(id, type) {
    const c = ceremonies.get(id);
    ceremonies.delete(id);
    if (!c || c.type !== type || c.expires < now()) throw new Error('This request has expired, try again');
    return c;
  }

  const setupValid = token => db.setupExpires(hash(token)) > now();

  function session(token) {
    const key = hash(token), s = token ? db.session(key) : null;
    if (!s) return null;
    if (now() - s.used > SESSION_IDLE) { db.removeSession(key); return null; }
    db.touchSession(key, now());
    return { id: key.slice(0, 16), label: s.label, passkey: s.passkey, paired: !!s.paired };
  }

  function openSession(passkey, label, paired = false) {
    const token = random();
    db.addSession({ hash: hash(token), passkey, label: String(label || '').slice(0, 200), at: now(), paired });
    return { token };
  }

  // Another Glaring asking to be paired: id (secret, only it knows) -> {code, label, passkey, expires}.
  const pairings = new Map();
  function openPairings() {
    for (const [id, p] of pairings) if (p.expires < now()) pairings.delete(id);
    return pairings;
  }

  return {
    origin,
    host,

    /** For a Glaring that wants to be paired: the code to show, and the id to ask with. */
    startPairing(label) {
      const open = openPairings();
      while (open.size >= MAX_PAIRINGS) open.delete(open.keys().next().value);
      const id = random(), code = Array.from({ length: 8 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
      open.set(id, { code, label: String(label || '').slice(0, 100), passkey: '', expires: now() + PAIR_TTL });
      return { id, code: code.slice(0, 4) + '-' + code.slice(4) };
    },

    /** Somebody logged in (current: their session) enters the code. Returns the other Glaring's name. */
    approvePairing(code, current) {
      const p = [...openPairings().values()].find(x => !x.passkey && x.code === cleanCode(code));
      if (!p) throw new Error('Wrong or expired code');
      p.passkey = current.passkey;
      return p.label;
    },

    /** {token} once approved, {waiting} until then, {} when there is no such request (any more). */
    pollPairing(id) {
      const p = openPairings().get(String(id));
      if (!p) return {};
      if (!p.passkey) return { waiting: true };
      pairings.delete(String(id));
      return openSession(p.passkey, p.label, true);
    },
    /** For somebody with a shell on the server: a code that pairs one Glaring, once. */
    createPairCode() {
      const code = random();
      db.addPairCode(hash(code), now() + PAIR_CODE_TTL, now());
      return code;
    },

    /** {token} for a code of createPairCode. No passkey stands behind it: removed in the list of logins. */
    redeemPairCode(code, label) {
      if (!db.takePairCode(hash(code), now())) throw new Error('Wrong or expired code');
      return openSession('', String(label || '').slice(0, 100), true);
    },
    setupValid,
    session,

    createSetupLink() {
      const token = random(), expires = now() + SETUP_TTL;
      db.addSetup(hash(token), expires, now());
      return { token, expires, url: `${origin}/setup#${token}` };
    },

    /** Setup links not used yet stop working. */
    revokeSetupLinks() { db.revokeSetups(); },

    async registrationOptions({ setup = '', session: current = '' } = {}) {
      if (!setupValid(setup) && !session(current)) throw new Error('Not allowed to add a passkey');
      const options = await generateRegistrationOptions({
        rpName: 'Glaring',
        rpID,
        userName: 'hearth',
        userDisplayName: `Glaring (${host})`,
        attestationType: 'none',
        // ES256 and RS256 only: the library's default puts ML-DSA first where Node has it, and some
        // password managers (Proton Pass) create such a passkey but cannot log in with it.
        supportedAlgorithmIDs: [-7, -257],
        excludeCredentials: db.passkeys().map(p => ({ id: p.id })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      });
      return { ceremony: begin({ type: 'register', challenge: options.challenge, setup, session: current }), options };
    },

    async register({ ceremony, response, name, label }) {
      const c = take(ceremony, 'register');
      const { verified, registrationInfo } = await verifyRegistrationResponse({
        response, expectedChallenge: c.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
      });
      if (!verified) throw new Error('Passkey not accepted');
      // Taken only now: a cancelled or failed attempt leaves the link usable.
      if (!(setupValid(c.setup) && db.takeSetup(hash(c.setup))) && !session(c.session)) throw new Error('Not allowed to add a passkey');
      const { id, publicKey, counter } = registrationInfo.credential;
      db.addPasskey({ id, publicKey, counter, name: String(name || 'Passkey').slice(0, 100), at: now() });
      // The login is listed by its browser, the passkey by its name.
      return openSession(id, label || name);
    },

    async loginOptions() {
      const options = await generateAuthenticationOptions({ rpID, userVerification: 'required' });
      return { ceremony: begin({ type: 'login', challenge: options.challenge }), options };
    },

    async login({ ceremony, response, label }) {
      const c = take(ceremony, 'login');
      const passkey = db.passkey(String(response?.id || ''));
      if (!passkey) throw new Error('Unknown passkey');
      const { verified, authenticationInfo } = await verifyAuthenticationResponse({
        response, expectedChallenge: c.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
        credential: { id: passkey.id, publicKey: new Uint8Array(passkey.publicKey), counter: passkey.counter },
      });
      if (!verified) throw new Error('Login failed');
      db.usePasskey(passkey.id, authenticationInfo.newCounter, now());
      return openSession(passkey.id, label);
    },

    logout(token) { db.removeSession(hash(token)); },
    sessions: () => db.sessions().filter(s => now() - s.used <= SESSION_IDLE).map(({ hash: h, paired, ...s }) => ({ id: h.slice(0, 16), ...s, paired: !!paired })),
    revokeSession(id) { for (const s of db.sessions()) if (s.hash.slice(0, 16) === id) db.removeSession(s.hash); },
    passkeys: () => db.passkeys().map(({ id, name, created, used }) => ({ id, name, created, used })),
    removePasskey(id) { db.removePasskey(id); },
  };
}

module.exports = { createAuth, publicUrl, SETUP_TTL, SESSION_IDLE };
