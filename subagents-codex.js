// Codex's subagents (seen with codex-cli 0.180.0): each is a thread with a rollout file of its own,
//   ~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<thread>.jsonl
// whose first line names the session it belongs to and the thread that spawned it. The file begins
// with a copy of the parent's history (lines before subagent_history_start_ordinal). The task given
// to a subagent is stored encrypted.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createFollower, newLog, add, brief, textOf, time, safeId, readDir } = require('./subagents-log');

const TAIL = 2 << 20;
const HEAD = 512 * 1024; // the first line holds Codex's instructions too

const init = () => ({ ...newLog(), from: 0, status: null, endedAt: 0 });

function parse(log, line) {
  const p = line.payload || {};
  if (line.type === 'session_meta') { if (p.source?.subagent) log.from = p.subagent_history_start_ordinal || 0; return; }
  if (line.ordinal < log.from) return; // the parent's
  const at = line.timestamp;
  if (line.type === 'event_msg') {
    if (p.type === 'task_started') { log.status = 'running'; log.startedAt ||= time(at); }
    else if (p.type === 'task_complete') { log.status = 'done'; log.endedAt = time(at); }
    // Before its own first task, the copied history ends as interrupted.
    else if (p.type === 'turn_aborted' && log.status) { log.status = 'stopped'; log.endedAt = time(at); }
    log.lastAt = Math.max(log.lastAt, time(at));
    return;
  }
  if (line.type !== 'response_item') return;
  if (p.type === 'agent_message') {
    if (!/Message Type: NEW_TASK/.test(textOf(p.content))) return;
    const encrypted = p.content.some(c => c.type === 'encrypted_content');
    add(log, 'prompt', encrypted ? '' : textOf(p.content).split('Payload:\n')[1], at, encrypted ? { encrypted: true } : {});
  } else if (p.type === 'message') {
    if (p.role === 'assistant') add(log, 'text', textOf(p.content), at);
  } else if (p.type === 'function_call' || p.type === 'custom_tool_call') add(log, 'tool', brief(p.arguments ?? p.input), at, { name: String(p.name || '') });
  else if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') add(log, 'result', textOf(p.output), at);
  else if (p.type === 'web_search_call') add(log, 'tool', brief(p.action), at, { name: 'web_search' });
}

function codexSubagents({ env = process.env, home = os.homedir() } = {}) {
  const root = path.join(env.CODEX_HOME || path.join(home, '.codex'), 'sessions');
  const follow = createFollower(), roots = new Map(), heads = new Map();

  const subDirs = (dir, desc) => readDir(dir).filter(e => e.isDirectory()).map(e => e.name).sort((a, b) => (desc ? b.localeCompare(a) : a.localeCompare(b)));
  // Day folders as 'YYYY/MM/DD', the newest first.
  function* days() {
    for (const y of subDirs(root, true)) for (const m of subDirs(path.join(root, y), true))
      for (const d of subDirs(path.join(root, y, m), true)) yield `${y}/${m}/${d}`;
  }

  function rootOf(session) {
    const known = roots.get(session);
    if (known && fs.existsSync(path.join(root, known.day, known.name))) return known;
    for (const day of days()) {
      const name = readDir(path.join(root, day)).find(f => f.name.endsWith(`-${session}.jsonl`))?.name;
      if (name) { const found = { day, name }; roots.set(session, found); return found; }
    }
    return null;
  }

  // The first line of a rollout: null for one that is no subagent's.
  function head(file) {
    if (heads.has(file)) return heads.get(file);
    let out = null, fd;
    try {
      fd = fs.openSync(file, 'r');
      const buf = Buffer.alloc(HEAD), n = fs.readSync(fd, buf, 0, HEAD, 0), end = buf.indexOf(10);
      if (end < 0 && n < HEAD) return null; // still being written
      const p = JSON.parse(buf.toString('utf8', 0, end)).payload;
      const spawn = p.source?.subagent?.thread_spawn;
      if (spawn) out = { id: p.id, session: p.session_id, parent: spawn.parent_thread_id, path: spawn.agent_path, nickname: spawn.agent_nickname, role: spawn.agent_role, at: time(p.timestamp) };
    } catch {} finally { if (fd !== undefined) fs.closeSync(fd); }
    heads.set(file, out);
    return out;
  }

  // Subagent rollouts of the session: written on its day or later.
  function children(session) {
    const own = rootOf(session), out = [];
    if (!own) return out;
    for (const day of days()) {
      if (day < own.day) break;
      for (const f of readDir(path.join(root, day))) {
        if (!f.name.endsWith('.jsonl') || (day === own.day && f.name <= own.name)) continue;
        const file = path.join(root, day, f.name), h = head(file);
        if (h && safeId(h.id) && (h.session === session || h.parent === session)) out.push({ ...h, file });
      }
    }
    return out;
  }

  const logOf = file => follow(file, init, parse, { tail: TAIL });

  return {
    exists: session => !!rootOf(session),
    sessionOf: body => (body.agent_id ? null : body.session_id),
    live: () => null,
    list(session) {
      return children(session).map(c => {
        const log = logOf(c.file);
        const task = String(c.path || '').split('/').pop().replace(/_/g, ' ');
        return {
          id: c.id, parentId: c.parent !== session ? safeId(c.parent) || null : null,
          type: String(c.role || c.nickname || ''), description: (task || String(c.nickname || '')).slice(0, 200),
          status: log?.data.status === 'running' ? null : log?.data.status ?? null,
          startedAt: c.at || log?.born || 0, updatedAt: log?.mtime || 0, lastAt: log?.data.endedAt || log?.data.lastAt || log?.mtime || 0,
        };
      });
    },
    transcript(session, id) {
      const child = children(session).find(c => c.id === id);
      return child ? logOf(child.file)?.data || null : null;
    },
  };
}

module.exports = { codexSubagents };
