const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createBots } = require('../bots');
const { openStore } = require('../store');
const { resolveShell } = require('../pty-sessions');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'glaring-bots-'));

function setup() {
  const dir = temp(), project = temp(), store = openStore(':memory:');
  const bots = createBots({ store: () => store, dir });
  return { dir, project, bots };
}
const promptFile = launch => /Read the file (.+\.md) and/.exec(launch.prompt.at(-1))[1];

test('a bot needs a name, an instruction, and rights its CLI can be held to', () => {
  const { bots, project } = setup();
  const ok = { name: 'Reviewer', cli: 'claude', instruction: 'Review', project };
  assert.throws(() => bots.save({ ...ok, name: '' }), /name/);
  assert.throws(() => bots.save({ ...ok, instruction: '' }), /instruction/);
  assert.throws(() => bots.save({ ...ok, cli: 'opencode', rights: 'read' }), /cannot be held/);
  assert.throws(() => bots.save({ ...ok, project: '', skillPaths: ['a/SKILL.md'] }), /absolute/);
  const bot = bots.save(ok);
  assert.throws(() => bots.save(ok), /exists already/);
  assert.equal(bots.save({ ...bot, instruction: 'Other' }).id, bot.id);
  assert.equal(bots.list().length, 1);
  bots.remove(bot.id);
  assert.deepEqual(bots.list(), []);
});

test('a start puts instruction, skills and note in one file and prompts once', async () => {
  const { bots, project } = setup();
  fs.mkdirSync(path.join(project, '.claude', 'agents'), { recursive: true });
  fs.writeFileSync(path.join(project, '.claude', 'agents', 'r.md'), 'From the repo');
  bots.saveSkill('style', 'Short sentences');
  const bot = bots.save({ name: 'R', cli: 'claude', project, instructionPath: '.claude/agents/r.md', skills: ['style'], rights: 'read' });
  const run = await bots.start(bot.id, { note: 'Only today' });
  assert.equal(run.cwd, path.resolve(project));
  assert.equal(run.shell, 'claude');
  const first = bots.launch(run.task, 'claude');
  const task = fs.readFileSync(promptFile(first), 'utf8');
  for (const part of ['From the repo', 'Short sentences', 'Only today']) assert.ok(task.includes(part), part);
  assert.ok(first.flags.includes('--tools=Read,Grep,Glob'));
  // A later start of the tab: the same rights, no second prompt.
  const again = bots.launch(run.task, 'claude');
  assert.deepEqual(again.prompt, []);
  assert.deepEqual(again.flags, first.flags);
  assert.equal(bots.launch(run.task, 'codex'), null);
  assert.equal(bots.launch('../../x', 'claude'), null);
});

test('a missing file stops the start before a worktree is made', async () => {
  const { bots, project } = setup();
  execFileSync('git', ['init', '-q'], { cwd: project });
  const bot = bots.save({ name: 'R', cli: 'codex', project, instruction: 'x', skillPaths: ['gone/SKILL.md'], worktree: true });
  await assert.rejects(bots.start(bot.id), /Skill not found/);
  assert.ok(!fs.existsSync(project + '.worktrees'));
});

test('a bot with a worktree starts in a new one', async () => {
  const { bots, project } = setup();
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...a], { cwd: project });
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'x');
  const bot = bots.save({ name: 'My Bot!', cli: 'claude', project, instruction: 'x', worktree: true });
  const run = await bots.start(bot.id);
  assert.match(path.basename(run.cwd), /^bot-my-bot-\d{4}-\d{4}-[a-f0-9]{4}$/);
  assert.ok(fs.existsSync(path.join(run.cwd, '.git')));
});

test('the prompt goes before the flags, quoted for the shell', () => {
  const bot = { prompt: ["Read the file C:\\Users\\O'Neil\\a.md and carry out the task in it."], flags: ['--tools=Read,Grep,Glob'] };
  const env = { Path: 'C:\\x' };
  const win = resolveShell('claude', { platform: 'win32', exists: () => false, env, bot, via: 'cmd' });
  assert.equal(win.args.at(-1), `Write-Host ""; claude 'Read the file C:\\Users\\O''Neil\\a.md and carry out the task in it.' '--tools=Read,Grep,Glob'`);
  const unix = resolveShell('codex', { platform: 'linux', exists: () => false, env: {}, bot: { prompt: ['two words'], flags: [] } });
  assert.match(unix.args[1], /^echo; codex 'two words' --no-daemon; exec/);
});
