const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSpotify } = require('../spotify');

const ID = 'a'.repeat(32);
const REDIRECT = 'http://127.0.0.1:4455/spotify/callback';

/** A Spotify that answers from `answers` ("METHOD /path": [status, body]) and notes the requests. */
function setup(answers = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'glaring-spotify-')), 'spotify.json');
  const calls = [];
  let time = 1e9;
  const fetch = async (url, { method, body }) => {
    const key = `${method} ${new URL(url).pathname.replace('/v1', '')}`;
    calls.push({ key, url, body: String(body || '') });
    const [status, json] = answers[key] || (key === 'POST /api/token' ? [200, { access_token: 'access', refresh_token: 'refresh', expires_in: 3600 }] : [200, null]);
    return { ok: status < 400, status, headers: new Headers(), json: async () => json, text: async () => (json ? JSON.stringify(json) : '') };
  };
  const spotify = createSpotify({ file, fetch, now: () => time });
  const login = async () => {
    await spotify.act({ op: 'config', value: ID });
    const { url } = await spotify.act({ op: 'login' }, REDIRECT);
    await spotify.callback(new URLSearchParams({ code: 'c', state: new URL(url).searchParams.get('state') }));
  };
  return { spotify, file, calls, login, tick: ms => { time += ms; } };
}

test('the login uses PKCE and the tokens never reach the page', async () => {
  const s = setup();
  await s.login();
  const exchange = s.calls[0].body;
  assert.match(exchange, /code_verifier=/);
  assert.ok(!exchange.includes('client_secret'));
  const status = await s.spotify.status(REDIRECT);
  assert.equal(status.loggedIn, true);
  assert.ok(!JSON.stringify(status).includes('access'));
  assert.ok(!JSON.stringify(status).includes('refresh'));
});

test('a callback with another state, or a second time, is refused', async () => {
  const s = setup();
  await s.spotify.act({ op: 'config', value: ID });
  const { url } = await s.spotify.act({ op: 'login' }, REDIRECT);
  await assert.rejects(s.spotify.callback(new URLSearchParams({ code: 'c', state: 'other' })), /expired/);
  const good = new URLSearchParams({ code: 'c', state: new URL(url).searchParams.get('state') });
  await s.spotify.callback(good);
  await assert.rejects(s.spotify.callback(good), /expired/);
});

test('what plays is reduced to what the sidebar shows', async () => {
  const s = setup({
    'GET /me/player': [200, { is_playing: true, progress_ms: 5, item: { name: 'Song', duration_ms: 10, artists: [{ name: 'A' }, { name: 'B' }], album: { images: [{ url: 'big' }, { url: 'mid' }] } }, device: { id: 'd', volume_percent: 40 } }],
    'GET /me/player/devices': [200, { devices: [{ id: 'd', name: 'PC' }] }],
  });
  await s.login();
  const status = await s.spotify.status(REDIRECT);
  assert.deepEqual(status.player, { playing: true, title: 'Song', artist: 'A, B', image: 'mid', progress: 5, duration: 10, device: 'd', volume: 40 });
  assert.deepEqual(status.devices, [{ id: 'd', name: 'PC' }]);
});

test('commands keep their values in range and unknown ones are refused', async () => {
  const s = setup();
  await s.login();
  await s.spotify.act({ op: 'volume', value: 500 });
  assert.ok(s.calls.at(-1).url.endsWith('volume_percent=100'));
  await assert.rejects(s.spotify.act({ op: 'toString' }), /Unknown/);
});

test('an old token is renewed once for requests at the same time', async () => {
  const s = setup();
  await s.login();
  s.tick(4000e3);
  await s.spotify.status(REDIRECT);
  assert.equal(s.calls.filter(c => c.body.includes('grant_type=refresh_token')).length, 1);
});

test('a revoked login is forgotten, the client ID stays', async () => {
  const answers = {};
  const s = setup(answers);
  await s.login();
  answers['POST /api/token'] = [400, { error: 'invalid_grant' }];
  s.tick(4000e3);
  const status = await s.spotify.status(REDIRECT);
  assert.equal(status.loggedIn, false);
  assert.equal(status.clientId, ID);
});

test('logging out removes the tokens from the file', async () => {
  const s = setup();
  await s.login();
  await s.spotify.act({ op: 'logout' });
  assert.deepEqual(JSON.parse(fs.readFileSync(s.file, 'utf8')), { clientId: ID });
});
