const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSubagents } = require('../subagents');
const { createFollower, brief } = require('../subagents-log');
const { stateOf, conversationOf, syncHooks } = require('../agent-hooks');

// The logs of the CLIs as the adapters expect them, made up for the tests.
function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hearth-sub-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = (rel, lines) => {
    const f = path.join(home, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, lines.map(l => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n');
    return f;
  };
  let at = Date.now();
  const subagents = createSubagents({ env: {}, home, now: () => at });
  return { home, file, subagents, later: ms => (at += ms) };
}

const SESSION = '11111111-2222-3333-4444-555555555555';
const stamp = (ms = 0) => new Date(Date.now() + ms).toISOString();

const claudeDir = `.claude/projects/C--work/${SESSION}`;
function claudeAgent(file, id, meta, entries) {
  file(`${claudeDir}/subagents/agent-${id}.meta.json`, [meta]);
  return file(`${claudeDir}/subagents/agent-${id}.jsonl`, entries);
}
const said = (role, content, ms) => ({ type: role, timestamp: stamp(ms), message: { role, content } });

test('Claude: list with nesting and status, transcript with the answer', t => {
  const { file, subagents } = setup(t);
  file(`${claudeDir}.jsonl`, [{}]);
  claudeAgent(file, 'aaaa1111', { agentType: 'Explore', description: 'count words', finished: true }, [
    said('user', 'Read words.txt<system-reminder>hidden</system-reminder>', -5000),
    { type: 'attachment', attachment: { type: 'environment' } },
    said('assistant', [{ type: 'thinking', thinking: 'secret' }, { type: 'tool_use', name: 'Read', input: { file_path: '/w/words.txt' } }], -4000),
    said('user', [{ type: 'tool_result', content: 'x'.repeat(5000) }], -3000),
    'not json',
    said('assistant', [{ type: 'text', text: '<b>3</b>' }], -2000),
  ]);
  claudeAgent(file, 'bbbb2222', { agentType: 'general-purpose', description: 'inner', parentAgentId: 'aaaa1111' }, [said('user', 'go', -1000)]);
  subagents.event('t1', 'claude', 'UserPromptSubmit', { session_id: SESSION });
  const [first, second] = subagents.list('t1', 'claude');
  assert.deepEqual([first.description, first.type, first.status, first.parentId], ['count words', 'Explore', 'done', null]);
  assert.deepEqual([second.status, second.parentId], ['running', 'aaaa1111']);
  const log = subagents.read('t1', 'claude', 'aaaa1111');
  assert.deepEqual(log.entries.map(e => e.kind), ['prompt', 'tool', 'result', 'text']);
  assert.equal(log.entries[0].text, 'Read words.txt');
  assert.deepEqual([log.entries[1].name, log.entries[1].text], ['Read', '/w/words.txt']);
  assert.ok(log.entries[2].text.length < 1100, 'long results are cut');
  assert.equal(log.entries[3].text, '<b>3</b>'); // as text; the window shows it as such
  assert.equal(log.answer, log.entries[3].seq);
  assert.deepEqual(subagents.read('t1', 'claude', 'aaaa1111', log.entries[2].seq).entries.map(e => e.seq), [log.entries[3].seq]);
});

test('Claude: the report handed back to the caller is the answer', t => {
  const { file, subagents } = setup(t);
  file(`${claudeDir}.jsonl`, [{}]);
  claudeAgent(file, 'aaaa1111', { finished: true }, [
    said('user', 'go'),
    said('assistant', [{ type: 'tool_use', id: 'h1', name: 'SubagentHandback', input: { message: 'three words' } }]),
    said('user', [{ type: 'tool_result', tool_use_id: 'h1', content: 'delivered' }]),
  ]);
  subagents.event('t1', 'claude', 'Stop', { session_id: SESSION });
  const log = subagents.read('t1', 'claude', 'aaaa1111');
  assert.deepEqual(log.entries.map(e => [e.kind, e.text]), [['prompt', 'go'], ['text', 'three words']]);
  assert.equal(log.answer, log.entries[1].seq);
});

test('Claude: what the hooks tell, and a quiet log, decide whether one still runs', t => {
  const { file, subagents, later } = setup(t);
  file(`${claudeDir}.jsonl`, [{}]);
  const log = claudeAgent(file, 'aaaa1111', { description: 'd' }, [said('user', 'go')]);
  const hook = (name, id = 'aaaa1111') => subagents.event('t1', 'claude', name, { session_id: SESSION, agent_id: id });
  const status = () => subagents.list('t1', 'claude')[0].status;
  hook('SubagentStart');
  assert.equal(status(), 'running');
  later(30 * 60e3);
  assert.equal(status(), 'running', 'a told start holds longer than a quiet log');
  hook('SubagentStop');
  assert.equal(status(), 'done');
  hook('SubagentStart'); // resumed
  assert.equal(status(), 'running');
  later(61 * 60e3);
  assert.equal(status(), 'stopped');
  fs.appendFileSync(log, JSON.stringify(said('assistant', [{ type: 'text', text: 'late' }])) + '\n');
  subagents.event('t1', 'claude', 'SessionEnd', { session_id: SESSION });
  later(1000);
  assert.equal(status(), 'stopped', 'the CLI is gone');
});

test('a tab only shows the subagents of its own session, and no file is named by the client', t => {
  const { file, subagents } = setup(t);
  file(`${claudeDir}.jsonl`, [{}]);
  claudeAgent(file, 'aaaa1111', { description: 'd', finished: true }, [said('user', 'go')]);
  file('.claude/projects/C--work/secret.jsonl', [said('user', 'secret')]);
  subagents.event('t1', 'claude', 'UserPromptSubmit', { session_id: SESSION });
  assert.deepEqual(subagents.list('t2', 'claude'), []);
  assert.equal(subagents.read('t2', 'claude', 'aaaa1111'), null);
  for (const id of ['../../secret', 'secret', '..', '', 'aaaa1111/../x']) assert.equal(subagents.read('t1', 'claude', id), null, id);
  for (const cli of ['codex', 'constructor', '__proto__', '']) assert.deepEqual(subagents.list('t1', cli), []);
  // Session ids that are paths are not taken.
  subagents.event('t3', 'claude', 'Stop', { session_id: `../C--work/${SESSION}` });
  assert.deepEqual(subagents.list('t3', 'claude'), []);
  // A session without a log (yet, or a subagent's own) does not replace the one with subagents.
  subagents.event('t1', 'claude', 'Stop', { session_id: '99999999-none' });
  assert.equal(subagents.list('t1', 'claude').length, 1);
  subagents.forget('t1');
  assert.deepEqual(subagents.list('t1', 'claude'), []);
});

test('Claude: a cleared conversation starts without the subagents of the one before', t => {
  const { file, subagents } = setup(t);
  file(`${claudeDir}.jsonl`, [{}]);
  claudeAgent(file, 'aaaa1111', { finished: true }, [said('user', 'go')]);
  subagents.event('t1', 'claude', 'Stop', { session_id: SESSION });
  subagents.event('t1', 'claude', 'SessionStart', { session_id: '22222222-new', source: 'clear' });
  assert.deepEqual(subagents.list('t1', 'claude'), []);
});

test('Codex: rollouts of the session, without the copied history of the parent', t => {
  const { file, subagents } = setup(t);
  const day = '.codex/sessions/2026/12/27';
  const line = (ordinal, type, payload) => ({ timestamp: stamp(), ordinal, type, payload });
  file(`${day}/rollout-2026-12-27T10-00-00-${SESSION}.jsonl`, [line(0, 'session_meta', { id: SESSION, session_id: SESSION, source: 'cli' })]);
  file(`${day}/rollout-2026-12-27T10-00-05-child-0001.jsonl`, [
    line(0, 'session_meta', { id: 'child-0001', session_id: SESSION, timestamp: stamp(), subagent_history_start_ordinal: 3,
      source: { subagent: { thread_spawn: { parent_thread_id: SESSION, agent_path: '/root/count_words', agent_nickname: 'Harvey' } } } }),
    line(1, 'response_item', { type: 'message', role: 'assistant', content: [{ text: 'the parent said this' }] }),
    line(2, 'event_msg', { type: 'turn_aborted' }),
    line(3, 'event_msg', { type: 'task_started' }),
    line(4, 'response_item', { type: 'agent_message', content: [{ type: 'input_text', text: 'Message Type: NEW_TASK\nPayload:\n' }, { type: 'encrypted_content' }] }),
    line(5, 'response_item', { type: 'function_call', name: 'shell', arguments: '{"command":"ls"}' }),
    line(6, 'response_item', { type: 'function_call_output', output: 'a.txt' }),
    line(7, 'response_item', { type: 'message', role: 'assistant', content: [{ text: '3' }] }),
    line(8, 'event_msg', { type: 'task_complete' }),
  ]);
  file(`${day}/rollout-2026-12-27T10-00-09-other-0001.jsonl`, [line(0, 'session_meta', { id: 'other-0001', session_id: 'else', source: { subagent: { thread_spawn: { parent_thread_id: 'else' } } } })]);
  subagents.event('t1', 'codex', 'UserPromptSubmit', { session_id: SESSION });
  assert.deepEqual(subagents.list('t1', 'codex').map(a => [a.id, a.description, a.type, a.status, a.parentId]), [['child-0001', 'count words', 'Harvey', 'done', null]]);
  const log = subagents.read('t1', 'codex', 'child-0001');
  assert.deepEqual(log.entries.map(e => [e.kind, e.text]), [['prompt', ''], ['tool', 'ls'], ['result', 'a.txt'], ['text', '3']]);
  assert.equal(log.entries[0].encrypted, true);
});

test('Copilot: the subagents in the log of the session, followed as it grows', t => {
  const { file, subagents } = setup(t);
  const ev = (type, data, agentId) => ({ type, timestamp: stamp(), data, ...(agentId ? { agentId } : {}) });
  const log = file(`.copilot/session-state/${SESSION}/events.jsonl`, [
    ev('tool.execution_start', { toolCallId: 'call1', toolName: 'task', arguments: { prompt: 'count' } }),
    ev('subagent.started', { toolCallId: 'call1', agentName: 'research', agentDescription: 'count words' }, 'agent-0001'),
    ev('user.message', { content: 'count' }, 'agent-0001'),
    ev('assistant.message', { content: 'the main agent' }),
    ev('tool.execution_start', { toolCallId: 'c2', toolName: 'view', arguments: { path: '/w' } }, 'agent-0001'),
    ev('tool.execution_complete', { toolCallId: 'c2', success: false, error: { message: 'no' } }, 'agent-0001'),
  ]);
  subagents.event('t1', 'copilot', 'userPromptSubmitted', { sessionId: SESSION });
  subagents.event('t1', 'copilot', 'postToolUse', { sessionId: 'the-subagents-own' });
  assert.deepEqual(subagents.list('t1', 'copilot').map(a => [a.description, a.status]), [['count words', 'running']]);
  const first = subagents.read('t1', 'copilot', 'agent-0001');
  assert.deepEqual(first.entries.map(e => [e.kind, e.text, !!e.error]), [['prompt', 'count', false], ['tool', '/w', false], ['result', 'no', true]]);
  fs.appendFileSync(log, JSON.stringify(ev('assistant.message', { content: '3' }, 'agent-0001')) + '\n' + JSON.stringify(ev('subagent.completed', {}, 'agent-0001')) + '\n');
  const next = subagents.read('t1', 'copilot', 'agent-0001', first.entries.at(-1).seq);
  assert.deepEqual([next.agent.status, next.entries.map(e => e.text), next.answer], ['done', ['3'], next.entries[0].seq]);
});

test('Antigravity: child conversations, their task and their hooks', t => {
  const { file, subagents } = setup(t);
  const brain = id => `.gemini/antigravity-cli/brain/${id}/.system_generated`;
  const child = 'child-conv-1';
  file(`${brain(SESSION)}/subagents/${child}.json`, [{ conversationId: child, subagentDescriptor: { typeName: 'self', role: 'count words' } }]);
  file(`${brain(child)}/messages/m1.json`, [{ sender: SESSION, recipient: child, content: 'Count the words', timestamp: stamp() }]);
  file(`${brain(child)}/logs/transcript.jsonl`, [
    { type: 'PLANNER_RESPONSE', created_at: stamp(), tool_calls: [{ name: 'run_command', args: { CommandLine: '"wc -w"' } }] },
    { type: 'GENERIC', created_at: stamp(), content: '3' },
  ]);
  const hook = (event, conversationId) => subagents.event('t1', 'agy', event, { conversationId, rootConversationId: SESSION });
  hook('PreInvocation', child);
  assert.deepEqual(subagents.list('t1', 'agy').map(a => [a.description, a.type, a.status]), [['count words', 'self', 'running']]);
  assert.deepEqual(subagents.read('t1', 'agy', child).entries.map(e => [e.kind, e.text]), [['prompt', 'Count the words'], ['tool', 'wc -w'], ['result', '3']]);
  hook('Stop', child);
  assert.equal(subagents.list('t1', 'agy')[0].status, 'done');
});

test('a log is followed line by line, also a line written in two parts; of a large one the end', t => {
  const { home } = setup(t);
  const file = path.join(home, 'log.jsonl'), follow = createFollower();
  const read = o => follow(file, () => ({ got: [] }), (d, l) => d.got.push(l.n), o).data;
  fs.writeFileSync(file, '{"n":1}\n{"n":');
  assert.deepEqual(read().got, [1]);
  fs.appendFileSync(file, '2}\n');
  assert.deepEqual(read().got, [1, 2]);
  fs.writeFileSync(file, '{"n":3}\n'); // written anew
  assert.deepEqual(read().got, [3]);
  const large = Array.from({ length: 100 }, (_, n) => JSON.stringify({ n })).join('\n') + '\n';
  const other = createFollower();
  fs.writeFileSync(file, large);
  const data = other(file, () => ({ got: [] }), (d, l) => d.got.push(l.n), { tail: 100 }).data;
  assert.equal(data.truncated, true);
  assert.equal(data.got.at(-1), 99);
  assert.ok(data.got.length < 20);
});

test('tool arguments are said short', () => {
  assert.equal(brief({ file_path: '/a', content: 'long' }), '/a');
  assert.equal(brief('{"command":"ls -l"}'), 'ls -l');
  assert.equal(brief({ x: 1 }), '{"x":1}');
  assert.equal(brief('text(1)'), 'text(1)');
});

test('the subagent hooks of Claude change neither the state nor the conversation of the tab', t => {
  for (const event of ['SubagentStart', 'SubagentStop']) {
    assert.equal(stateOf(event, { agent_id: 'a' }, 'working'), '');
    assert.equal(stateOf(event, {}, 'done'), '');
    assert.equal(conversationOf(event, { session_id: 's', agent_id: 'a' }, 'claude'), null);
  }
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hearth-sub-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude'));
  syncHooks({ claude: true }, { scriptDir: path.join(home, 'hooks'), env: {}, home });
  const hooks = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8')).hooks;
  assert.ok(hooks.SubagentStart && hooks.SubagentStop);
});
