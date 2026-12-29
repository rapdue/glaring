// Antigravity's subagents (seen with agy 1.6.3): conversations of their own,
//   ~/.gemini/antigravity-cli/brain/<conversation>/.system_generated/
//     subagents/<child>.json       {conversationId, subagentDescriptor: {typeName, role}}
//     logs/transcript.jsonl        what the conversation did
//     messages/<id>.json           {sender, recipient, content, timestamp}: the task comes from here
// The hooks Glaring already has report them with rootConversationId (PreInvocation, Stop).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createFollower, newLog, add, brief, time, safeId, readJson, readDir } = require('./subagents-log');

const TAIL = 2 << 20;
const MAX_DEPTH = 6;

const init = () => ({ ...newLog(), status: null });

function parse(log, line) {
  const at = line.created_at;
  log.startedAt ||= time(at);
  log.lastAt = Math.max(log.lastAt, time(at));
  // Done: an answer of the model that calls no tool, until something follows.
  log.status = line.type === 'PLANNER_RESPONSE' && !line.tool_calls?.length && !line.error ? 'done' : null;
  if (line.type === 'PLANNER_RESPONSE') {
    add(log, 'text', line.content, at);
    for (const c of line.tool_calls || []) add(log, 'tool', brief(c.args), at, { name: String(c.name || '') });
  } else if (line.type === 'GENERIC') add(log, 'result', line.content, at, line.exit_code ? { error: true } : {});
  else if (line.type === 'ERROR_MESSAGE') add(log, 'result', line.error, at, { error: true });
}

function agySubagents({ home = os.homedir() } = {}) {
  const brain = path.join(home, '.gemini', 'antigravity-cli', 'brain');
  const follow = createFollower();
  const dirOf = id => path.join(brain, id, '.system_generated');
  const logOf = id => follow(path.join(dirOf(id), 'logs', 'transcript.jsonl'), init, parse, { tail: TAIL });

  // All subagents below the conversation: [{id, owner, type, role}]
  function children(session) {
    const out = [], seen = new Set([session]);
    const walk = (owner, depth) => {
      for (const f of readDir(path.join(dirOf(owner), 'subagents'))) {
        const j = f.name.endsWith('.json') && readJson(path.join(dirOf(owner), 'subagents', f.name));
        const id = safeId(j?.conversationId);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push({ id, owner, type: String(j.subagentDescriptor?.typeName || ''), role: String(j.subagentDescriptor?.role || '') });
        if (depth < MAX_DEPTH) walk(id, depth + 1);
      }
    };
    walk(session, 1);
    return out;
  }

  const taskOf = (id, owner) => readDir(path.join(dirOf(id), 'messages'))
    .filter(f => f.name.endsWith('.json') && f.name !== 'read.json')
    .map(f => readJson(path.join(dirOf(id), 'messages', f.name)))
    .filter(m => m?.sender === owner && m.recipient === id)
    .sort((a, b) => time(a.timestamp) - time(b.timestamp))[0];

  return {
    exists: session => fs.existsSync(dirOf(session)),
    sessionOf: body => body.rootConversationId || body.conversationId,
    live(event, body) {
      if (!body.rootConversationId || body.rootConversationId === body.conversationId) return null;
      return { id: body.conversationId, running: event !== 'Stop' };
    },
    list(session) {
      return children(session).map(c => {
        const log = logOf(c.id);
        return {
          id: c.id, parentId: c.owner !== session ? c.owner : null,
          type: c.type, description: (c.role || c.type).slice(0, 200), status: log?.data.status ?? null,
          startedAt: log?.data.startedAt || 0, updatedAt: log?.mtime || 0, lastAt: log?.data.lastAt || log?.mtime || 0,
        };
      });
    },
    transcript(session, id) {
      const child = children(session).find(c => c.id === id);
      const log = child && logOf(id);
      if (!log) return null;
      const task = taskOf(id, child.owner);
      const entries = task ? [{ seq: 0, kind: 'prompt', text: String(task.content || '').slice(0, 20000), at: time(task.timestamp) }, ...log.data.entries] : log.data.entries;
      return { entries, truncated: log.data.truncated };
    },
  };
}

module.exports = { agySubagents };
