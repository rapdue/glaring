// The subagents of the AI CLI in a tab, read only: which there are, whether they run, and what they
// did. The CLI's hooks tell which session is the tab's; the rest is read from the CLI's own logs by
// one adapter per CLI. A client names a tab and a subagent, never a file.
//
// An adapter: exists(session), sessionOf(hookBody), live(event, hookBody) -> {id, running} | null,
// list(session) -> [{id, parentId, type, description, status, startedAt, updatedAt, lastAt}] with
// status done | failed | stopped | null (not ended as far as the log tells),
// transcript(session, id) -> {entries, truncated} | null.
const { claudeSubagents } = require('./subagents-claude');
const { codexSubagents } = require('./subagents-codex');
const { copilotSubagents } = require('./subagents-copilot');
const { agySubagents } = require('./subagents-agy');
const { safeId } = require('./subagents-log');

const QUIET = 10 * 60e3; // no end in the log and nothing written for this long: it was stopped
const QUIET_LIVE = 60 * 60e3; // ... when a hook told its start: a long command may run
const MAX_LISTED = 100;
const MAX_SESSIONS = 5; // per tab and CLI, the newest first

const adapters = o => ({ claude: claudeSubagents(o), codex: codexSubagents(o), copilot: copilotSubagents(o), agy: agySubagents(o) });

function createSubagents({ now = Date.now, ...options } = {}) {
  const byCli = adapters(options);
  const tabs = new Map(); // tab -> {cli: {sessions: [id], live: Map(id -> {running, at}), endedAt}}
  const adapterOf = cli => (Object.hasOwn(byCli, cli) ? byCli[cli] : null);
  const stateOf = (tab, cli) => tabs.get(tab)?.[cli];

  /** A hook event of the tab's CLI (see agent-hooks.js). */
  function event(tab, cli, name, body = {}) {
    const adapter = adapterOf(cli);
    if (!tab || !adapter || !body) return;
    let own = tabs.get(tab);
    if (!own) tabs.set(tab, own = {});
    const s = (own[cli] ||= { sessions: [], live: new Map(), endedAt: 0 });
    if (/^sessionend$/i.test(name)) { s.endedAt = now(); return; }
    const session = safeId(adapter.sessionOf(body));
    if (session) {
      // A cleared conversation starts without the subagents of the one before.
      if (name === 'SessionStart' && body.source === 'clear') { s.sessions = []; s.live.clear(); }
      if (s.sessions[0] !== session) s.sessions = [session, ...s.sessions.filter(x => x !== session)].slice(0, MAX_SESSIONS);
    }
    const live = adapter.live(name, body);
    if (live && safeId(live.id)) s.live.set(live.id, { running: live.running, at: now() });
  }

  const forget = tab => tabs.delete(tab);

  // The newest session with a log: a new one has none before its first prompt, and ids of a
  // subagent's own session never get one.
  const sessionOf = (tab, cli) => stateOf(tab, cli)?.sessions.find(id => adapterOf(cli).exists(id)) || '';

  function status(item, s) {
    let live = s.live.get(item.id);
    // Written well after the hook: what the log says is newer.
    if (live?.running && item.status && item.lastAt > live.at + 2000) live = null;
    let out = item.status;
    if (live) out = live.running ? null : out || 'done';
    if (out) return out;
    const last = Math.max(item.updatedAt, live?.at || 0);
    return s.endedAt > last || now() - last > (live ? QUIET_LIVE : QUIET) ? 'stopped' : 'running';
  }

  function items(tab, cli) {
    const session = sessionOf(tab, cli);
    if (!session) return { session, list: [] };
    const s = stateOf(tab, cli);
    const list = adapterOf(cli).list(session)
      .sort((a, b) => a.startedAt - b.startedAt)
      .slice(-MAX_LISTED)
      .map(({ updatedAt, lastAt, ...item }) => {
        const st = status({ ...item, updatedAt, lastAt }, s);
        return { ...item, status: st, endedAt: st === 'running' ? 0 : lastAt };
      });
    return { session, list };
  }

  return {
    event,
    forget,
    list(tab, cli) {
      try { return items(tab, cli).list; } catch { return []; }
    },
    /** A subagent and its activity after entry `after`; null when it is not one of the tab's. */
    read(tab, cli, id, after = -1) {
      const { session, list } = items(tab, cli);
      const agent = list.find(a => a.id === id);
      const log = agent && adapterOf(cli).transcript(session, id);
      if (!log) return null;
      const entries = log.entries.filter(e => e.seq > after);
      // The last thing an ended subagent said is its answer.
      const answer = agent.status === 'done' && [...log.entries].reverse().find(e => e.kind === 'text')?.seq;
      return { agent, entries, truncated: !!log.truncated, answer: answer || null };
    },
  };
}

module.exports = { createSubagents };
