const test = require('node:test');
const assert = require('node:assert/strict');
const { createMascot, buildPrompt, buildCommand, cleanQuip, cleanModel, scanLocalFacts, harmlessSummary, parseKeywords } = require('../mascot');

test('cleanQuip strips ansi, quotes and keeps one punchy line', () => {
  assert.equal(cleanQuip('\x1b[33m"Sideproject ist fertig. Klick endlich!"\x1b[0m\n'), 'Sideproject ist fertig. Klick endlich!');
  assert.equal(cleanQuip('Thinking: hmm\n„Ein Job wartet auf dich.“\n'), 'Ein Job wartet auf dich.');
  assert.ok(cleanQuip('a'.repeat(300)).length <= 180);
});

test('cleanModel allows safe model names and rejects shell chars', () => {
  assert.equal(cleanModel('claude-haiku-4-5'), 'claude-haiku-4-5');
  assert.equal(cleanModel('anthropic/claude-haiku-4-5'), 'anthropic/claude-haiku-4-5');
  assert.equal(cleanModel('haiku; rm -rf /'), '');
  assert.equal(cleanModel(''), '');
});

test('buildCommand sets headless read-only flags and model', () => {
  const c = buildCommand('claude', 'haiku', 'hi');
  assert.equal(c.bin, 'claude');
  assert.ok(c.args.includes('--no-session-persistence'));
  assert.ok(c.args.includes('--tools'));
  assert.ok(c.args.includes('--model'));
  assert.ok(c.args.includes('haiku'));
  assert.equal(c.stdin, 'hi');

  const x = buildCommand('codex', 'gpt-5.4-mini', 'hi');
  assert.equal(x.bin, 'codex');
  assert.ok(x.args.includes('read-only'));
  assert.ok(x.args.includes('-m'));
  assert.equal(x.stdin, 'hi');
});

test('buildPrompt sanitizes metadata and respects language', () => {
  const p = buildPrompt({ event: 'done', pageName: 'Work\n$(evil)', tabTitle: 'build', count: 2, lang: 'de', tone: 'cheeky' });
  assert.ok(p.includes('Deutsch'));
  assert.ok(p.includes('2 Jobs'));
  assert.ok(!p.includes('$('));
});

test('createMascot selects installed CLI and runs hidden command', async () => {
  let seen = null;
  const mascot = createMascot({
    hasCmd: async c => c === 'claude',
    run: async cmd => { seen = cmd; return '"Fertig! Schau mal bei Work vorbei."'; },
  });
  const info = await mascot.info();
  assert.deepEqual(info.installed, ['claude']);
  const r = await mascot.quip({ event: 'done', pageName: 'Work', model: 'haiku', lang: 'de' });
  assert.equal(r.ok, true);
  assert.equal(r.cli, 'claude');
  assert.equal(r.model, 'haiku');
  assert.equal(r.text, 'Fertig! Schau mal bei Work vorbei.');
  assert.equal(seen.bin, 'claude');
});

test('scanLocalFacts reads git branch and TODOs locally without network', async () => {
  const facts = await scanLocalFacts(process.cwd());
  assert.ok(facts);
  assert.ok(typeof facts.branch === 'string');
  assert.ok(Array.isArray(facts.todos));
});

test('parseKeywords and harmlessSummary keep only harmless counts and task IDs', () => {
  assert.deepEqual(parseKeywords('TODO, temp fix, HACK; TODO'), ['TODO', 'temp fix', 'HACK']);
  const summary = harmlessSummary({
    repo: 'secret-corp',
    branch: 'secret-branch',
    dirtyCount: 3,
    counts: { TODO: 4, 'temp fix': 1 },
    todos: [{ file: 'auth.ts', line: 12, tag: 'TODO', task: 'PRO-42' }],
  });
  assert.ok(summary.includes('4x TODO'));
  assert.ok(summary.includes('1x temp fix'));
  assert.ok(summary.includes('PRO-42'));
  assert.ok(!summary.includes('auth.ts'));
  assert.ok(!summary.includes('secret-corp'));
});

test('buildPrompt names the project only together with its code context', () => {
  assert.match(buildPrompt({ code: '12x TODO', project: 'hearth' }), /project "hearth"/);
  assert.doesNotMatch(buildPrompt({ project: 'hearth' }), /hearth/);
});
