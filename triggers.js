// Bots that start on their own: daily at a time, or when a review of a pull request is asked of the
// user. Only while Glaring runs, and only by the server the bot was saved on.
const PR_EVERY = 5 * 60000;

/** bots: bots.js. store: store.js. open(run): starts the run in a new tab. */
function createTriggers({ bots, store, serverId, open }) {
  const errors = new Map(); // bot id -> why it did not start
  const looked = new Map(); // bot id -> when its pull requests were asked for
  let running = false;

  // What has been started already: {botId: {day} | {prs: [numbers]}}.
  const seen = () => { try { return JSON.parse(store().getSettings().settings.botSeen || '{}'); } catch { return {}; } };
  const note = (id, value) => {
    const all = seen();
    if (value) all[id] = value; else delete all[id];
    store().saveSettings({ set: { botSeen: JSON.stringify(all) } });
  };
  const day = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const due = (t, d) => d.getHours() * 60 + d.getMinutes() >= Number(t.time.slice(0, 2)) * 60 + Number(t.time.slice(3));

  /** After a bot was saved: a time that has passed today counts from tomorrow. */
  function saved(bot, before, now = new Date()) {
    errors.delete(bot.id);
    looked.delete(bot.id);
    const t = bot.trigger, old = before?.trigger;
    if (t?.type === old?.type && t?.time === old?.time && before?.project === bot.project) return;
    note(bot.id, t?.type === 'daily' && due(t, now) ? { day: day(now) } : null);
  }

  async function daily(bot, now) {
    const t = bot.trigger;
    if ((t.weekdays && [0, 6].includes(now.getDay())) || !due(t, now) || seen()[bot.id]?.day === day(now)) return;
    note(bot.id, { day: day(now) }); // first: a start that fails is not tried every minute
    open(await bots.start(bot.id, { now }));
    errors.delete(bot.id);
  }

  async function review(bot, now) {
    if (now - (looked.get(bot.id) ?? -PR_EVERY) < PR_EVERY) return;
    looked.set(bot.id, +now);
    const numbers = (await bots.reviewRequests(bot.project)).map(p => p.number);
    errors.delete(bot.id);
    const known = seen()[bot.id]?.prs;
    // The first look: only requests that come from now on start the bot.
    if (!known) return note(bot.id, { prs: numbers });
    const fresh = numbers.find(n => !known.includes(n));
    if (fresh === undefined) return;
    note(bot.id, { prs: [...known, fresh].slice(-200) }); // one at a time
    open(await bots.start(bot.id, { pr: fresh, now }));
  }

  async function tick(now = new Date()) {
    if (running) return;
    running = true;
    for (const bot of bots.list()) {
      if (!bot.trigger || bot.trigger.server !== serverId()) continue;
      try {
        await (bot.trigger.type === 'pr' ? review(bot, now) : daily(bot, now));
      } catch (e) {
        errors.set(bot.id, e.message);
        console.error(`Glaring: bot ${bot.name}: ${e.message}`);
      }
    }
    running = false;
  }

  return { tick, saved, errors: () => Object.fromEntries(errors) };
}

module.exports = { createTriggers };
