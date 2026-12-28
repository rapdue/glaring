// GitHub Copilot CLI's subagents (seen with 1.0.129): all in the session's own log,
//   ~/.copilot/session-state/<session>/events.jsonl
// A subagent's events carry its agentId; subagent.started names the `task` call that made it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createFollower, newLog, add, brief, time, safeId } = require('./subagents-log');

const init = () => ({ agents: new Map(), calls: new Map() });

function parse(all, line) {
  const d = line.data || {}, at = line.timestamp;
  if (line.type === 'tool.execution_start' && d.toolName === 'task') all.calls.set(d.toolCallId, { prompt: d.arguments?.prompt, by: line.agentId });
  if (line.type === 'subagent.started') {
    const id = safeId(line.agentId || d.toolCallId), call = all.calls.get(d.toolCallId);
    if (!id) return;
    const log = newLog();
    log.startedAt = time(at);
    if (call?.prompt) add(log, 'prompt', call.prompt, at);
    all.agents.set(id, { id, parentId: safeId(call?.by) || null, type: String(d.agentName || d.agentType || ''), description: String(d.agentDescription || d.agentDisplayName || '').slice(0, 200), status: null, endedAt: 0, prompt: String(call?.prompt || '').trim(), log });
    return;
  }
  // A CLI that stops or starts again takes its running subagents with it.
  if (line.type === 'session.shutdown' || line.type === 'session.resume') {
    for (const a of all.agents.values()) if (!a.status) { a.status = 'stopped'; a.endedAt = time(at); }
    return;
  }
  const a = line.agentId && all.agents.get(line.agentId);
  if (!a) return;
  a.log.lastAt = Math.max(a.log.lastAt, time(at));
  switch (line.type) {
    case 'subagent.completed': a.status = 'done'; a.endedAt = time(at); break;
    case 'subagent.failed': a.status = 'failed'; a.endedAt = time(at); break;
    // It was given more to do.
    case 'assistant.turn_start': a.status = null; a.endedAt = 0; break;
    case 'user.message': if (String(d.content || '').trim() !== a.prompt) add(a.log, 'prompt', d.content, at); break;
    case 'assistant.message': add(a.log, 'text', d.content, at); break;
    case 'tool.execution_start': add(a.log, 'tool', brief(d.arguments), at, { name: String(d.toolName || '') }); break;
    case 'tool.execution_complete': add(a.log, 'result', d.result?.content ?? d.error?.message, at, d.success === false ? { error: true } : {}); break;
  }
}

function copilotSubagents({ env = process.env, home = os.homedir() } = {}) {
  const root = path.join(env.COPILOT_HOME || path.join(home, '.copilot'), 'session-state');
  const follow = createFollower();
  const fileOf = session => path.join(root, session, 'events.jsonl');
  const read = session => follow(fileOf(session), init, parse);

  return {
    exists: session => fs.existsSync(fileOf(session)),
    sessionOf: body => body.sessionId || body.session_id,
    live: () => null,
    list(session) {
      const log = read(session);
      return log ? [...log.data.agents.values()].map(({ log: own, prompt, endedAt, ...a }) => ({
        ...a, startedAt: own.startedAt, updatedAt: endedAt || own.lastAt || own.startedAt, lastAt: endedAt || own.lastAt || own.startedAt,
      })) : [];
    },
    transcript: (session, id) => read(session)?.data.agents.get(id)?.log || null,
  };
}

module.exports = { copilotSubagents };
