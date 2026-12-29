// How much of its plan each AI CLI has used. Only the vendor knows: each is asked with the login its
// CLI already stored, and that token goes to the vendor it belongs to and nowhere else. It is never
// renewed (that could log the CLI out) and never passed on to the page. Antigravity tells it itself
// (`agy usage`), so its login is not read.
// None of the addresses is documented, so every answer is read defensively. A window is {id: 5h, week,
// 5d, credits …, scope? (the models it is for), pct (used, 0-100), resetsAt (ms, 0: unknown)}. Only a
// CLI that is logged in is listed, with no windows while its vendor gives none.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const MINUTE = 60e3;
// How long an answer is used, and the least between two requests asked for by hand. Anthropic is
// quick to refuse, so it is asked seldom.
const PACE = { claude: [15 * MINUTE, MINUTE], codex: [3 * MINUTE, 15e3], copilot: [3 * MINUTE, 15e3], agy: [5 * MINUTE, 15e3] };
const CACHE_AGE = 7 * 86400e3; // of the answer Copilot CLI keeps

const toMs = v => !v ? 0 : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : (Date.parse(v) || 0);
const win = (id, used, reset, scope) => typeof used === 'number' && Number.isFinite(used) ? { id, ...(scope && { scope }), pct: Math.min(100, Math.max(0, used)), resetsAt: toMs(reset) } : null;
const WEEK = 7 * 86400;
const spanId = seconds => !seconds ? 'limit' : seconds >= WEEK ? 'week' : seconds >= 86400 ? `${Math.round(seconds / 86400)}d` : `${Math.round(seconds / 3600)}h`;

const runCli = (bin, args, options) => new Promise(done => {
  const child = execFile(bin, args, { timeout: 5000, windowsHide: true, ...options }, (e, out, err) => done({ ok: !e, out: String(out || ''), err: String(err || ''), missing: e?.code === 'ENOENT' }));
  child?.stdin?.end();
});
/** True when version a is at least b. */
const atLeast = (a, b) => a.localeCompare(b, undefined, { numeric: true }) >= 0;

function createLimits({ home = os.homedir(), env = process.env, platform = process.platform, fetch = globalThis.fetch, run = runCli, now = Date.now } = {}) {
  const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
  const codexHome = env.CODEX_HOME || path.join(home, '.codex');
  const getJson = async (url, headers) => {
    const r = await fetch(url, { headers: { 'User-Agent': 'glaring', ...headers }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) {
      const error = new Error(`HTTP ${r.status}`);
      // Too many requests: not again before the vendor says so.
      if (r.status === 429) error.holdMs = (Number(r.headers?.get('retry-after')) || 900) * 1000;
      throw error;
    }
    return r.json();
  };

  async function claude() {
    const c = readJson(path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), '.credentials.json'))?.claudeAiOauth;
    // On macOS the login is in the keychain, which is not read: whether there is one stays unknown.
    if (!c?.accessToken) return platform === 'darwin' ? { plan: '', windows: [] } : null;
    const none = { plan: c.subscriptionType || '', windows: [] };
    // An expired token is renewed by the CLI when it next runs.
    if (c.expiresAt && c.expiresAt < now()) return none;
    let j;
    try {
      j = await getJson('https://api.anthropic.com/api/oauth/usage', { Authorization: `Bearer ${c.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20' });
    } catch (e) { return { ...none, holdMs: e.holdMs }; }
    // limits[] names every model with a limit of its own; the older fields only know some.
    let windows = (Array.isArray(j.limits) ? j.limits : [])
      .map(l => l && win(l.kind === 'session' ? '5h' : 'week', l.percent, l.resets_at, l.scope?.model?.display_name)).filter(Boolean);
    if (!windows.length) {
      windows = [['5h', j.five_hour], ['week', j.seven_day], ['week', j.seven_day_opus, 'Opus'], ['week', j.seven_day_sonnet, 'Sonnet']]
        .map(([id, w, scope]) => w && win(id, w.utilization, w.resets_at, scope)).filter(Boolean);
    }
    return { plan: none.plan, windows };
  }

  // Codex writes the limits of each answer into its session log: what is used when it cannot be asked.
  function codexLog() {
    const newest = dir => { try { return fs.readdirSync(dir).sort().reverse(); } catch { return []; } };
    const root = path.join(codexHome, 'sessions');
    let looked = 0;
    for (const y of newest(root)) for (const m of newest(path.join(root, y))) for (const d of newest(path.join(root, y, m))) {
      const dir = path.join(root, y, m, d);
      for (const f of newest(dir)) {
        if (++looked > 10) return null;
        let lines = [];
        try { lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n'); } catch {}
        for (let i = lines.length - 1; i >= 0; i--) {
          if (!lines[i].includes('"rate_limits"')) continue;
          try {
            const j = JSON.parse(lines[i]), l = j.payload?.rate_limits;
            const windows = [l?.primary, l?.secondary].map(w => w && win(spanId(w.window_minutes * 60), w.used_percent, w.resets_at)).filter(Boolean);
            if (windows.length) return { plan: l.plan_type || '', windows, at: toMs(j.timestamp) };
          } catch {}
        }
      }
    }
    return null;
  }

  async function codex() {
    const t = readJson(path.join(codexHome, 'auth.json'))?.tokens;
    // No ChatGPT login (or only an API key): there is no plan.
    if (!t?.access_token) return null;
    try {
        const j = await getJson('https://chatgpt.com/backend-api/wham/usage', { Authorization: `Bearer ${t.access_token}`, 'ChatGPT-Account-Id': t.account_id || '' });
      const windows = [j.rate_limit?.primary_window, j.rate_limit?.secondary_window]
        .map(w => w && win(spanId(w.limit_window_seconds), w.used_percent, w.reset_at)).filter(Boolean);
      if (windows.length) return { plan: j.plan_type || '', windows };
    } catch {}
    return codexLog() || { plan: '', windows: [] };
  }

  // The account Copilot CLI is logged in to: {login, host}. Its config file may hold comments.
  function copilotLogin() {
    let text = '';
    try { text = fs.readFileSync(path.join(env.COPILOT_HOME || path.join(home, '.copilot'), 'config.json'), 'utf8'); } catch {}
    try {
      const c = JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
      const user = c.lastLoggedInUser || c.loggedInUsers?.[0] || c.logged_in_users?.[0];
      return user?.login ? { login: user.login, host: String(user.host || 'github.com').replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase() } : null;
    } catch { return null; }
  }

  // The last answer Copilot CLI itself got for that account.
  function copilotCache(login) {
    const dir = env.COPILOT_HOME
      || (platform === 'win32' ? path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'copilot')
        : platform === 'darwin' ? path.join(home, 'Library', 'Caches', 'copilot') : path.join(env.XDG_CACHE_HOME || path.join(home, '.cache'), 'copilot'));
    const entries = Object.values(readJson(path.join(dir, 'copilot-user-cache.json'))?.copilotUserCache || {});
    return entries.filter(e => e?.response?.login?.toLowerCase() === login.toLowerCase() && now() - toMs(e.retrievedAt) < CACHE_AGE)
      .sort((a, b) => toMs(b.retrievedAt) - toMs(a.retrievedAt))[0];
  }

  function copilotAnswer(j) {
    const reset = j.quota_reset_date_utc || j.quota_reset_date;
    const windows = [['credits', 'premium_interactions'], ['chat', 'chat'], ['completions', 'completions']].map(([id, key]) => {
      const q = j.quota_snapshots?.[key];
      return q && (q.unlimited || q.entitlement !== 0) && win(id, q.unlimited ? 0 : 100 - q.percent_remaining, reset);
    }).filter(Boolean);
    return { plan: j.copilot_plan || '', windows };
  }

  async function copilot() {
    const user = copilotLogin(), host = user?.host || 'github.com';
    // A token is only sent to the GitHub it is for.
    if (host !== 'github.com' && !host.endsWith('.ghe.com')) return null;
    let token = env.COPILOT_GITHUB_TOKEN;
    if (!token) {
      // gh may be logged in to several accounts: the one Copilot uses, not the active one.
      const r = await run('gh', ['auth', 'token', ...(user ? ['--hostname', host, '--user', user.login] : [])]);
      token = r.ok ? r.out.trim() : '';
    }
    const cached = () => {
      const e = user && copilotCache(user.login);
      return e ? { ...copilotAnswer(e.response), at: toMs(e.retrievedAt) } : null;
    };
    if (!token) return cached();
    try {
      return copilotAnswer(await getJson(`https://api.${host}/copilot_internal/user`, { Authorization: `token ${token}` }));
    } catch (e) {
      const last = cached();
      if (last) return { ...last, holdMs: e.holdMs };
      throw e;
    }
  }

  // Antigravity: agy asks its vendor itself. Not on a version that has no usage command, where the
  // words would go to a model. A login it asks for is not asked again: that may open a browser.
  let agyOff = false;
  async function agy() {
    if (agyOff) return null;
    const options = { cwd: os.tmpdir(), env: { ...env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } };
    const v = await run('agy', ['--version'], options);
    const version = /\d+\.\d+\.\d+/.exec(v.out)?.[0];
    if (!v.ok || !version || !atLeast(version, '1.1.11')) return null;
    const args = atLeast(version, '1.5.22') ? ['usage', '--output-format', 'json'] : ['-p', '/usage', '--output-format', 'json', '--print-timeout', '20s'];
    const r = await run('agy', args, { ...options, timeout: 30000 });
    let data = null;
    for (const line of r.out.split('\n')) {
      try { const j = JSON.parse(line); if (j.status === 'SUCCESS' && j.command?.name === 'usage') data = j.command.data; } catch {}
    }
    if (!data?.groups) {
      if (/sign.?in|log.?in|authenticat/i.test(r.out + r.err)) agyOff = true;
      return { plan: '', windows: [], holdMs: 60 * MINUTE };
    }
    const windows = data.groups.flatMap(g => (g.buckets || []).map(b => !b.disabled && typeof b.remaining_fraction === 'number'
      && win(b.window === 'weekly' ? 'week' : b.window || 'limit', Math.round((1 - b.remaining_fraction) * 100), b.reset_time,
        String(g.name || '').replace(/ models$/i, '').replace(' and ', '/')))).filter(Boolean);
    // The shorter window first, as the other CLIs list them.
    windows.sort((a, b) => String(a.scope).localeCompare(String(b.scope)) * -1 || (a.id === 'week') - (b.id === 'week'));
    return { plan: '', windows };
  }

  const sources = { claude, codex, copilot, agy };
  const state = {}; // id -> { asked, value, pending }

  function one(id, fresh) {
    const s = state[id] ||= { asked: -Infinity, hold: 0, value: null, pending: null };
    if (s.pending) return s.pending;
    const [keep, min] = PACE[id];
    if (now() - s.asked < (fresh ? min : keep) || now() < s.hold) return s.value;
    s.asked = now();
    // No answer keeps the last one, with the time it is from. A thrown request (Copilot: the GitHub
    // login alone does not say there is a Copilot plan) lists nothing that was not listed before.
    return s.pending = sources[id]()
      .then(answer => {
        const { holdMs, ...v } = answer || {};
        if (holdMs) s.hold = now() + holdMs;
        if (!answer) s.value = null;
        else if (v.windows.length) s.value = { at: now(), ...v };
        else if (!s.value?.windows.length) s.value = { at: 0, ...v };
      })
      .catch(e => { if (e.holdMs) s.hold = now() + e.holdMs; })
      .then(() => { s.pending = null; return s.value; });
  }

  // {claude?, codex?, copilot?, agy?}: {plan, at, windows}. A window past its reset has nothing used.
  async function read(fresh = false) {
    const out = {};
    await Promise.all(Object.keys(sources).map(async id => {
      const v = await one(id, fresh);
      if (v) out[id] = { ...v, windows: v.windows.map(w => w.resetsAt && w.resetsAt <= now() ? { ...w, pct: 0, resetsAt: 0 } : w) };
    }));
    return out;
  }

  return { read };
}

module.exports = { createLimits };
