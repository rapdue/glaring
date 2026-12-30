// Spotify controls of the sidebar. The person brings their own app (client ID) of the Spotify developer
// dashboard; the login is the one for apps without a secret (PKCE). The tokens stay in a file of the
// data folder and are never given to the page, which only gets what is playing and sends commands.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ACCOUNTS = 'https://accounts.spotify.com';
const API = 'https://api.spotify.com/v1';
const SCOPE = 'user-read-playback-state user-modify-playback-state';
// Windows that ask at the same time share one answer.
const KEEP = 2000;

const range = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));
const COMMANDS = {
  play: () => ['PUT', '/me/player/play'],
  pause: () => ['PUT', '/me/player/pause'],
  next: () => ['POST', '/me/player/next'],
  previous: () => ['POST', '/me/player/previous'],
  seek: p => ['PUT', `/me/player/seek?position_ms=${range(p.value, 864e5)}`],
  volume: p => ['PUT', `/me/player/volume?volume_percent=${range(p.value, 100)}`],
  device: p => ['PUT', '/me/player', { device_ids: [String(p.value)] }],
};

/** What the page is told about an answer of GET /me/player, or null when nothing plays. */
function playerOf(body) {
  const item = body?.item;
  if (!body) return null;
  // Covers come largest first: the smallest that is still sharp in the sidebar.
  const images = item?.album?.images || item?.images || [];
  return {
    playing: !!body.is_playing,
    title: item?.name || '',
    artist: (item?.artists || []).map(a => a.name).join(', ') || item?.show?.name || '',
    image: (images[1] || images[0])?.url || '',
    progress: body.progress_ms || 0,
    duration: item?.duration_ms || 0,
    device: body.device?.id || '',
    volume: body.device?.supports_volume === false ? null : body.device?.volume_percent ?? null,
  };
}

function createSpotify({ file, fetch = globalThis.fetch, now = Date.now }) {
  let state = null, pending = null, renewing = null, cache = null, holdUntil = 0;
  const load = () => {
    if (!state) { try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { state = {}; } }
    return state;
  };
  const save = next => {
    state = next;
    cache = null;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state), { mode: 0o600 });
  };

  async function token(params) {
    const clientId = load().clientId;
    const r = await fetch(`${ACCOUNTS}/api/token`, { method: 'POST', body: new URLSearchParams({ client_id: clientId, ...params }), signal: AbortSignal.timeout(8000) });
    const body = await r.json().catch(() => ({}));
    // Logged out or another client ID while Spotify answered: the answer is no longer wanted.
    if (load().clientId !== clientId) throw new Error('The Spotify login changed');
    if (!r.ok) {
      // The login was revoked or ran out: only a new one helps.
      if (body.error === 'invalid_grant') save({ clientId });
      throw new Error(body.error_description || body.error || `Spotify: HTTP ${r.status}`);
    }
    save({ ...load(), access: body.access_token, expires: now() + (body.expires_in - 60) * 1000, refresh: body.refresh_token || load().refresh });
  }

  async function call(method, url, json) {
    if (!load().refresh) throw new Error('Not logged in to Spotify');
    if (now() < holdUntil) throw new Error('Spotify: too many requests, wait a moment');
    if (!load().access || now() >= load().expires) {
      renewing ||= token({ grant_type: 'refresh_token', refresh_token: load().refresh }).finally(() => { renewing = null; });
      await renewing;
    }
    const r = await fetch(API + url, {
      method,
      headers: { Authorization: `Bearer ${load().access}`, ...(json && { 'Content-Type': 'application/json' }) },
      body: json && JSON.stringify(json),
      signal: AbortSignal.timeout(8000),
    });
    let body = null;
    try { body = JSON.parse(await r.text()); } catch {}
    if (r.status === 429) holdUntil = now() + (Number(r.headers.get('retry-after')) || 30) * 1000;
    if (r.status === 401) save({ ...load(), access: '' });
    if (!r.ok) throw new Error(body?.error?.message || `Spotify: HTTP ${r.status}`);
    return body;
  }

  async function playback() {
    if (!cache || now() - cache.at >= KEEP) {
      const value = Promise.all([call('GET', '/me/player'), call('GET', '/me/player/devices')])
        .then(([player, devices]) => ({ player: playerOf(player), devices: (devices?.devices || []).filter(d => d.id).map(d => ({ id: d.id, name: d.name })) }))
        .catch(e => ({ error: e.message }));
      cache = { at: now(), value };
    }
    return cache.value;
  }

  return {
    async status(redirect) {
      const answer = load().refresh ? await playback() : {};
      // Read after the request: it may have ended the login.
      return { clientId: load().clientId || '', loggedIn: !!load().refresh, redirect, ...answer };
    },

    async act(p, redirect) {
      if (p.op === 'config') {
        const clientId = String(p.value || '').trim();
        if (clientId && !/^[0-9a-f]{32}$/i.test(clientId)) throw new Error('A client ID has 32 characters (0-9, a-f)');
        pending = null;
        save(clientId ? { clientId } : {});
        return { ok: true };
      }
      if (p.op === 'logout') {
        pending = null;
        save({ clientId: load().clientId });
        return { ok: true };
      }
      if (p.op === 'login') {
        if (!load().clientId) throw new Error('Enter the client ID first');
        pending = { redirect, verifier: crypto.randomBytes(48).toString('base64url'), state: crypto.randomBytes(16).toString('base64url') };
        return {
          url: `${ACCOUNTS}/authorize?${new URLSearchParams({
            client_id: load().clientId, response_type: 'code', redirect_uri: redirect, scope: SCOPE, state: pending.state,
            code_challenge_method: 'S256', code_challenge: crypto.createHash('sha256').update(pending.verifier).digest('base64url'),
          })}`,
        };
      }
      if (!Object.hasOwn(COMMANDS, p.op)) throw new Error('Unknown command');
      await call(...COMMANDS[p.op](p));
      cache = null;
      return { ok: true };
    },

    /** Spotify sends the browser back here. Only the login started last is taken, known by its state. */
    async callback(query) {
      const login = pending, code = query.get('code');
      if (!login || query.get('state') !== login.state) throw new Error('This login has expired, start it again in Glaring');
      pending = null;
      if (!code) throw new Error('Spotify did not log you in');
      await token({ grant_type: 'authorization_code', code, redirect_uri: login.redirect, code_verifier: login.verifier });
    },
  };
}

module.exports = { createSpotify };
