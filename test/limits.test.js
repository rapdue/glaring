const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createLimits } = require('../limits');

const NOW = Date.parse('2026-01-10T12:00:00Z');
const put = (home, file, data) => {
  const fp = path.join(home, file);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, typeof data === 'string' ? data : JSON.stringify(data));
};
const tmp = t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gv-limits-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
};
const answer = body => ({ ok: true, json: async () => body });
const ANSWERS = {
  'api.anthropic.com': { five_hour: { utilization: 14, resets_at: '2026-01-10T12:21:00Z' }, seven_day: { utilization: 24, resets_at: '2026-01-12T23:00:00Z' }, seven_day_opus: null },
  'chatgpt.com': { plan_type: 'plus', rate_limit: { primary_window: { used_percent: 3, limit_window_seconds: 18000, reset_at: NOW / 1000 + 60 }, secondary_window: { used_percent: 54, limit_window_seconds: 604800, reset_at: NOW / 1000 + 3600 } } },
  'api.github.com': { copilot_plan: 'business', quota_reset_date_utc: '2026-02-01T00:00:00Z', quota_snapshots: { premium_interactions: { percent_remaining: 42 }, chat: { unlimited: true, percent_remaining: 0 } } },
};
const AGY = { status: 'SUCCESS', command: { name: 'usage', data: { groups: [
  { name: 'Gemini Models', buckets: [{ window: 'weekly', remaining_fraction: 0.9, reset_time: '2026-01-13T00:00:00Z' }, { window: '5h', remaining_fraction: 1 }] },
  { name: 'Claude and GPT models', buckets: [{ window: '5h', remaining_fraction: 0.5 }] },
] } } };
const login = home => {
  put(home, '.claude/.credentials.json', { claudeAiOauth: { accessToken: 'claude-token', expiresAt: NOW + 3600e3, subscriptionType: 'pro' } });
  put(home, '.codex/auth.json', { tokens: { access_token: 'codex-token', account_id: 'acc' } });
};
const setup = (t, { fail = () => false, status = 500, answers = {}, gh = () => 'gh-token', agy = null } = {}) => {
  const home = tmp(t), calls = [], runs = [];
  let time = NOW;
  const limits = createLimits({
    home, env: {}, platform: 'linux', now: () => time,
    run: async (bin, args) => {
      runs.push([bin, ...args].join(' '));
      if (bin === 'gh') { const out = gh(args); return { ok: !!out, out: out || '', err: '' }; }
      if (!agy) return { ok: false, out: '', err: '', missing: true };
      return { ok: true, out: args[0] === '--version' ? agy.version : agy.out, err: '' };
    },
    fetch: async (url, { headers }) => {
      const host = new URL(url).host;
      calls.push([host, headers.Authorization]);
      return fail(host) ? { ok: false, status, headers: new Map([['retry-after', '1800']]) } : answer(answers[host] || ANSWERS[host]);
    },
  });
  return { home, calls, runs, limits, wait: ms => { time += ms; } };
};

test('each vendor gets only its own token, and the answers become windows', async t => {
  const { home, calls, limits } = setup(t);
  login(home);
  const r = await limits.read();
  assert.deepStrictEqual(calls.sort(), [['api.anthropic.com', 'Bearer claude-token'], ['api.github.com', 'token gh-token'], ['chatgpt.com', 'Bearer codex-token']]);
  assert.deepStrictEqual(r.claude.windows.map(w => [w.id, w.pct]), [['5h', 14], ['week', 24]]);
  assert.deepStrictEqual(r.codex.windows.map(w => [w.id, w.pct]), [['5h', 3], ['week', 54]]);
  assert.deepStrictEqual(r.copilot.windows.map(w => [w.id, w.pct]), [['credits', 58], ['chat', 0]]);
  assert.strictEqual(r.claude.plan, 'pro');
  assert.ok(!JSON.stringify(r).includes('token'));
});

test('an answer is kept, a refresh asks again soon (Claude after a minute), a failure keeps it', async t => {
  let down = false;
  const { home, calls, limits, wait } = setup(t, { fail: () => down });
  login(home);
  await limits.read();
  await limits.read(true);
  assert.strictEqual(calls.length, 3);
  down = true;
  wait(20e3);
  await limits.read(true);
  assert.strictEqual(calls.length, 5);
  wait(60e3);
  const r = await limits.read(true);
  assert.strictEqual(calls.length, 8);
  assert.strictEqual(r.claude.at, NOW);
  assert.strictEqual(r.claude.windows[0].pct, 14);
});

test('Claude is left alone for as long as a 429 says, also on a refresh', async t => {
  const { home, calls, limits, wait } = setup(t, { fail: host => host === 'api.anthropic.com', status: 429 });
  login(home);
  const asked = () => calls.filter(c => c[0] === 'api.anthropic.com').length;
  await limits.read();
  wait(20 * 60e3);
  await limits.read(true);
  assert.strictEqual(asked(), 1);
  wait(11 * 60e3);
  await limits.read();
  assert.strictEqual(asked(), 2);
});

test('limits[] names the models with a limit of their own', async t => {
  const { home, limits } = setup(t, { answers: { 'api.anthropic.com': { limits: [{ kind: 'session', percent: 17 }, { kind: 'weekly_all', percent: 25 }, { kind: 'weekly_scoped', percent: 40, scope: { model: { display_name: 'Fable' } } }] } } });
  login(home);
  assert.deepStrictEqual((await limits.read()).claude.windows.map(w => [w.id, w.scope, w.pct]), [['5h', undefined, 17], ['week', undefined, 25], ['week', 'Fable', 40]]);
});

test('Copilot is asked with the account its CLI uses, else its own last answer is shown', async t => {
  let token = 'work-token';
  const { home, calls, runs, limits, wait } = setup(t, { gh: () => token });
  put(home, '.copilot/config.json', '// written by copilot\n{"lastLoggedInUser":{"host":"https://github.com","login":"Work"}}');
  put(home, '.cache/copilot/copilot-user-cache.json', { copilotUserCache: { a: { retrievedAt: '2026-01-10T11:00:00Z', response: { login: 'work', ...ANSWERS['api.github.com'] } } } });
  await limits.read();
  assert.ok(runs.includes('gh auth token --hostname github.com --user Work'));
  assert.deepStrictEqual(calls, [['api.github.com', 'token work-token']]);
  token = '';
  wait(4 * 60e3);
  const { copilot } = await limits.read();
  assert.strictEqual(copilot.at, Date.parse('2026-01-10T11:00:00Z'));
  assert.strictEqual(copilot.windows[0].pct, 58);
});

test('Antigravity is asked through agy', async t => {
  const { runs, limits } = setup(t, { gh: () => '', agy: { version: '1.6.1', out: JSON.stringify(AGY) } });
  const { agy } = await limits.read();
  assert.ok(runs.includes('agy usage --output-format json'));
  assert.deepStrictEqual(agy.windows.map(w => [w.scope, w.id, w.pct]), [['Gemini', '5h', 0], ['Gemini', 'week', 10], ['Claude/GPT', '5h', 50]]);
});

test('an old agy gets no words that a model could answer, and a sign-in is asked for only once', async t => {
  const old = setup(t, { agy: { version: '1.1.0', out: '' } });
  assert.strictEqual((await old.limits.read()).agy, undefined);
  assert.deepStrictEqual(old.runs.filter(r => r.startsWith('agy')), ['agy --version']);
  const out = setup(t, { agy: { version: '1.6.1', out: 'Please sign in' } });
  await out.limits.read();
  out.wait(2 * 3600e3);
  assert.strictEqual((await out.limits.read(true)).agy, undefined);
  assert.strictEqual(out.runs.filter(r => r.startsWith('agy usage')).length, 1);
});

test('an expired Claude login is not used', async t => {
  const { home, calls, limits } = setup(t);
  put(home, '.claude/.credentials.json', { claudeAiOauth: { accessToken: 'old', expiresAt: NOW - 1 } });
  assert.deepStrictEqual((await limits.read()).claude, { at: 0, plan: '', windows: [] });
  assert.ok(!calls.some(c => c[0] === 'api.anthropic.com'));
});

test('only a logged-in CLI is listed', async t => {
  const { home, limits } = setup(t, { fail: () => true });
  put(home, '.codex/sessions/2026/01/09/rollout-a.jsonl', JSON.stringify({ payload: { rate_limits: { primary: { used_percent: 1, window_minutes: 300 } } } }));
  // No login files; a GitHub login whose request is refused.
  assert.deepStrictEqual(await limits.read(), {});
});

test('Codex falls back to its session log, where a window past its reset is empty', async t => {
  const { home, limits } = setup(t, { fail: host => host === 'chatgpt.com' });
  login(home);
  put(home, '.codex/sessions/2026/01/09/rollout-a.jsonl', JSON.stringify({ timestamp: '2026-01-09T10:00:00Z', payload: { rate_limits: { plan_type: 'plus', primary: { used_percent: 80, window_minutes: 300, resets_at: NOW / 1000 - 60 }, secondary: { used_percent: 54, window_minutes: 10080, resets_at: NOW / 1000 + 60 } } } }) + '\n');
  const { codex } = await limits.read();
  assert.strictEqual(codex.at, Date.parse('2026-01-09T10:00:00Z'));
  assert.deepStrictEqual(codex.windows, [{ id: '5h', pct: 0, resetsAt: 0 }, { id: 'week', pct: 54, resetsAt: NOW + 60e3 }]);
});
