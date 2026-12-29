// Handing a task on: the AI CLI of a tab asks Glaring, through its MCP tools, to start a bot that
// takes over once it is done, in a tab of its own and in the same folder.
const path = require('path');

const MAX_DEPTH = 3; // bots handing back and forth end here
const AGAIN_MS = 60000; // the same call repeated is one handover

/** bots: bots.js. sessions: pty-sessions.js. open(run): starts the run in a new tab. */
function createHandover({ bots, sessions, open, now = () => Date.now() }) {
  const recent = new Map(); // tab + bot -> when

  function find(to) {
    const name = String(to || '').trim().toLowerCase();
    const bot = bots.list().find(b => b.name.toLowerCase() === name);
    if (!bot) throw new Error(`There is no bot "${to}". list_agents names them.`);
    // An agent must not give the next one more freedom than the user has watched it with.
    if (bot.rights === 'full') throw new Error(`${bot.name} works without permission prompts: only the user starts it (button "Hand over" on the tab).`);
    return bot;
  }
  function session(tab) {
    const info = sessions.info(tab);
    if (!info) throw new Error('This session has no Glaring tab.');
    return info;
  }

  const list = () => {
    const all = bots.list();
    if (!all.length) return 'The user has not saved any bot in Glaring yet.';
    return all.map(b => `- ${b.name} (${b.cli}${b.rights === 'full' ? ', only the user can start it' : ''})${b.instruction ? ': ' + b.instruction.split('\n')[0].slice(0, 200) : ''}`).join('\n');
  };

  function plan(tab, to) {
    session(tab);
    const bot = find(to);
    sessions.next(tab, bot.name);
    return `Noted: ${bot.name} takes over when you are done. Call handoff then.`;
  }

  async function handoff(tab, { to, summary = '', folder = '' } = {}) {
    const info = session(tab);
    const bot = find(to);
    const depth = bots.depthOf(info.task) + 1;
    if (depth > MAX_DEPTH) throw new Error(`This task has been handed over ${MAX_DEPTH} times. Tell the user instead.`);
    // The folder the agent says it worked in (e.g. a worktree it made), if it is of the same repository.
    const where = folder ? path.resolve(info.folder, String(folder)) : info.folder;
    if (!bots.sameRepo(info.folder, where)) throw new Error('The folder is not part of the repository of this session.');
    const key = tab + ' ' + bot.id;
    if (now() - (recent.get(key) ?? -AGAIN_MS) < AGAIN_MS) throw new Error(`${bot.name} has just been started.`);
    recent.set(key, now());
    const note = 'Another agent has worked on this and hands over to you. What it reports:\n\n' + (String(summary).trim() || '(nothing)');
    try {
      open(await bots.start(bot.id, { folder: where, note, handover: true, depth }));
    } catch (e) {
      recent.delete(key);
      throw e;
    }
    sessions.next(tab, '');
    return `${bot.name} has started in a new tab. Tell the user, and do not wait for it.`;
  }

  return { list, plan, handoff };
}

module.exports = { createHandover };
