// Claude Code's subagents (seen with 2.1.355, not a documented format):
//   ~/.claude/projects/<project>/<session>/subagents/agent-<id>.jsonl   the subagent's transcript
//                                                    agent-<id>.meta.json {agentType, description,
//                                                      parentAgentId?, finished?}
// Nested subagents lie in the same folder. SubagentStart/SubagentStop hooks tell start and end live.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createFollower, newLog, add, brief, textOf, time, safeId, readJson, readDir } = require('./subagents-log');

const TAIL = 2 << 20;
const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/g;

function parse(log, line) {
  if (line.isMeta || (line.type !== 'user' && line.type !== 'assistant')) return;
  const at = line.timestamp, content = line.message?.content;
  log.startedAt ||= time(at);
  log.lastAt = Math.max(log.lastAt, time(at));
  if (typeof content === 'string') {
    const text = content.replace(REMINDER, '').trim();
    if (text) add(log, line.type === 'user' ? 'prompt' : 'text', text, at);
    return;
  }
  for (const part of Array.isArray(content) ? content : []) {
    if (part.type === 'text') {
      const text = String(part.text || '').replace(REMINDER, '').trim();
      if (text) add(log, line.type === 'user' ? 'prompt' : 'text', text, at);
    } else if (part.type === 'tool_use' && part.name === 'SubagentHandback' && part.input?.message) {
      // How a subagent hands its answer to its caller: shown as what it said, without the receipt.
      add(log, 'text', part.input.message, at);
      log.handback = part.id;
    } else if (part.type === 'tool_use') add(log, 'tool', brief(part.input), at, { name: String(part.name || '') });
    else if (part.type === 'tool_result' && !(log.handback && part.tool_use_id === log.handback)) add(log, 'result', textOf(part.content), at, part.is_error ? { error: true } : {});
  }
}

function claudeSubagents({ env = process.env, home = os.homedir() } = {}) {
  const root = path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects');
  const follow = createFollower(), dirs = new Map(); // session -> its folder

  // The session's folder, next to its transcript in the folder of its project.
  function dirOf(session) {
    const known = dirs.get(session);
    if (known && fs.existsSync(path.dirname(known))) return known;
    for (const p of readDir(root)) {
      if (!p.isDirectory()) continue;
      const dir = path.join(root, p.name, session);
      if (fs.existsSync(dir + '.jsonl') || fs.existsSync(dir)) { dirs.set(session, dir); return dir; }
    }
    return '';
  }

  const logOf = (dir, id) => follow(path.join(dir, 'subagents', `agent-${id}.jsonl`), newLog, parse, { tail: TAIL });

  return {
    exists: session => !!dirOf(session),
    sessionOf: body => body.session_id,
    live(event, body) {
      if (event !== 'SubagentStart' && event !== 'SubagentStop') return null;
      return { id: body.agent_id, running: event === 'SubagentStart' };
    },
    list(session) {
      const dir = dirOf(session), out = [];
      for (const f of dir ? readDir(path.join(dir, 'subagents')) : []) {
        const id = safeId(/^agent-(.+)\.jsonl$/.exec(f.name)?.[1]);
        const log = id && logOf(dir, id);
        if (!log) continue;
        const meta = readJson(path.join(dir, 'subagents', `agent-${id}.meta.json`)) || {};
        const prompt = log.data.entries.find(e => e.kind === 'prompt')?.text || '';
        out.push({
          id, parentId: safeId(meta.parentAgentId) || null,
          type: String(meta.agentType || ''), description: String(meta.description || prompt.split('\n')[0]).slice(0, 200),
          status: meta.finished ? 'done' : null,
          startedAt: (!log.data.truncated && log.data.startedAt) || log.born, updatedAt: log.mtime, lastAt: log.data.lastAt || log.mtime,
        });
      }
      return out;
    },
    transcript(session, id) {
      const dir = dirOf(session), log = dir && logOf(dir, id);
      return log ? log.data : null;
    },
  };
}

module.exports = { claudeSubagents };
