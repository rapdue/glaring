const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAuth, publicUrl, SETUP_TTL, SESSION_IDLE } = require('../auth');
const { openStore } = require('../store');
const { fakePasskey } = require('./fake-passkey');

const ORIGIN = 'https://glaring.example.ch';

function setup(url = ORIGIN) {
  const clock = { t: Date.UTC(2026, 0, 1) };
  const store = openStore(':memory:');
  const auth = createAuth({ store, url, now: () => clock.t });
  return { auth, store, clock };
}

// The first passkey of a server, registered through a setup link.
async function enrol(auth, key = fakePasskey(), name = 'Notebook') {
  const token = auth.createSetupLink().token;
  const { ceremony, options } = await auth.registrationOptions({ setup: token });
  const session = await auth.register({ ceremony, response: key.create(options, ORIGIN), name });
  return { key, token, session: session.token };
}

async function logIn(auth, key, origin = ORIGIN) {
  const { ceremony, options } = await auth.loginOptions();
  return auth.login({ ceremony, response: key.get(options, origin), label: 'Phone' });
}

test('the public URL names origin and passkey domain; plain http only on this machine', () => {
  assert.deepEqual(publicUrl('https://Glaring.example.ch/'), { origin: ORIGIN, rpID: 'glaring.example.ch', host: 'glaring.example.ch' });
  assert.deepEqual(publicUrl('http://localhost:4460'), { origin: 'http://localhost:4460', rpID: 'localhost', host: 'localhost' });
  for (const bad of ['http://glaring.example.ch', 'https://1.2.3.4', 'https://[::1]', 'ftp://x.ch', 'glaring.example.ch', 'https://x.ch/sub', ''])
    assert.throws(() => publicUrl(bad), /GLARING_PUBLIC_URL/, bad);
});

test('a setup link registers a passkey once and logs in', async () => {
  const { auth } = setup();
  const link = auth.createSetupLink();
  assert.equal(link.url, `${ORIGIN}/setup#${link.token}`);
  assert.equal(auth.setupValid(link.token), true);

  const key = fakePasskey();
  const { ceremony, options } = await auth.registrationOptions({ setup: link.token });
  assert.equal(options.rp.id, 'glaring.example.ch');
  assert.equal(options.authenticatorSelection.userVerification, 'required');
  // No ML-DSA: Proton Pass creates such a passkey but cannot log in with it.
  assert.deepEqual(options.pubKeyCredParams.map(p => p.alg), [-7, -257]);
  const { token } = await auth.register({ ceremony, response: key.create(options, ORIGIN), name: 'Notebook' });

  assert.ok(auth.session(token));
  assert.deepEqual(auth.passkeys().map(p => [p.id, p.name]), [[key.id, 'Notebook']]);
  assert.equal(auth.setupValid(link.token), false);
  await assert.rejects(auth.registrationOptions({ setup: link.token }));
});

test('without a valid setup link or session nothing can be registered', async () => {
  const { auth, clock } = setup();
  await assert.rejects(auth.registrationOptions({}));
  await assert.rejects(auth.registrationOptions({ setup: 'guessed' }));
  await assert.rejects(auth.registrationOptions({ session: 'guessed' }));
  const late = auth.createSetupLink().token;
  clock.t += SETUP_TTL + 1;
  assert.equal(auth.setupValid(late), false);
  await assert.rejects(auth.registrationOptions({ setup: late }));
});

test('one setup link cannot register two passkeys, even when both started before', async () => {
  const { auth } = setup();
  const token = auth.createSetupLink().token;
  const a = await auth.registrationOptions({ setup: token });
  const b = await auth.registrationOptions({ setup: token });
  await auth.register({ ceremony: a.ceremony, response: fakePasskey().create(a.options, ORIGIN) });
  await assert.rejects(auth.register({ ceremony: b.ceremony, response: fakePasskey().create(b.options, ORIGIN) }));
  assert.equal(auth.passkeys().length, 1);
});

test('a logged in session can add another passkey', async () => {
  const { auth } = setup();
  const { session } = await enrol(auth);
  const phone = fakePasskey();
  const { ceremony, options } = await auth.registrationOptions({ session });
  await auth.register({ ceremony, response: phone.create(options, ORIGIN), name: 'Phone' });
  assert.equal(auth.passkeys().length, 2);
  assert.ok((await logIn(auth, phone)).token);
});

test('login needs a known passkey, this origin, user verification and a fresh challenge', async () => {
  const { auth, clock } = setup();
  const { key } = await enrol(auth);
  assert.ok(auth.session((await logIn(auth, key)).token));

  await assert.rejects(logIn(auth, fakePasskey()));
  await assert.rejects(logIn(auth, key, 'https://evil.example.ch'));

  const first = await auth.loginOptions();
  const response = key.get(first.options, ORIGIN);
  await auth.login({ ceremony: first.ceremony, response });
  await assert.rejects(auth.login({ ceremony: first.ceremony, response }), 'replayed');

  const slow = await auth.loginOptions();
  const answer = key.get(slow.options, ORIGIN);
  clock.t += 10 * 60 * 1000;
  await assert.rejects(auth.login({ ceremony: slow.ceremony, response: answer }), 'expired');
});

test('a device that does not verify its user is refused', async () => {
  const { auth } = setup();
  const { ceremony, options } = await auth.registrationOptions({ setup: auth.createSetupLink().token });
  await assert.rejects(auth.register({ ceremony, response: fakePasskey({ verified: false }).create(options, ORIGIN) }));
  assert.equal(auth.passkeys().length, 0);
});

test('a session ends after 30 days without use, on logout and when revoked', async () => {
  const { auth, clock } = setup();
  const { key, session } = await enrol(auth);
  for (let i = 0; i < 3; i++) {
    clock.t += SESSION_IDLE - 1000;
    assert.ok(auth.session(session), 'use keeps it alive');
  }
  clock.t += SESSION_IDLE + 1;
  assert.equal(auth.session(session), null);

  const one = (await logIn(auth, key)).token;
  auth.logout(one);
  assert.equal(auth.session(one), null);

  const two = (await logIn(auth, key)).token;
  const [listed] = auth.sessions();
  assert.equal(listed.label, 'Phone');
  assert.ok(!JSON.stringify(listed).includes(two), 'the list does not hand out tokens');
  auth.revokeSession(listed.id);
  assert.equal(auth.session(two), null);
});

test('removing a passkey ends the sessions it opened', async () => {
  const { auth } = setup();
  const { key, session } = await enrol(auth);
  auth.removePasskey(key.id);
  assert.equal(auth.session(session), null);
  await assert.rejects(logIn(auth, key));
});

test('the database holds no usable token', async () => {
  const { auth, store } = setup();
  const open = auth.createSetupLink().token;
  const { session } = await enrol(auth);
  const stored = JSON.stringify(store.auth.dump());
  assert.ok(!stored.includes(session) && !stored.includes(open));
});
