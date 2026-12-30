// Saved pages (show_page) built again: what to do for it is kept with the page, and an AI CLI does
// it in a tab of its own, on the button or at a set time. Only while Glaring runs, and a time counts
// only for the server it was set on. The tab of the run before is closed when the next one starts.
const EVERY = [15, 30, 60, 240, 720];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const CLIS = ['claude', 'codex', 'copilot', 'opencode', 'agy'];
const STUCK = 30 * 60000; // a run without a page for this long no longer holds back the next one
const MAX_PROMPT = 20000;

const prompted = v => (typeof v === 'string' ? v.trim().slice(0, MAX_PROMPT) : '');
function cleanSchedule(s) {
  if (s?.type === 'every' && EVERY.includes(s.minutes)) return { type: 'every', minutes: s.minutes };
  if (s?.type === 'daily' && TIME.test(s.time || '')) return { type: 'daily', time: s.time };
  if (s) throw new Error('A schedule needs an interval or a time (HH:MM)');
  return null;
}
const day = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const passed = (time, d) => d.getHours() * 60 + d.getMinutes() >= Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/**
 * store: store.js. bots: bots.js (prepare). alive(tab): its process runs. drop(tab): closes it.
 * open(run): starts the run in a new tab and returns its id.
 */
function createPageRefresh({ store, bots, serverId, alive, open, drop }) {
  const page = id => {
    const doc = store().docs().find(d => d.id === id);
    if (!doc) throw new Error('No such page');
    return doc;
  };
  const put = (id, value) => store().setRefresh(id, value);
  const busy = (r, now) => !!r.pending && alive(r.tab) && now - r.ran < STUCK;

  /** The page whose run a tab is, or undefined. */
  const ownerOf = tab => (tab ? store().docs().find(d => d.refresh.tab === tab) : undefined);

  /**
   * A CLI showed a page and said how to build it. What the user has set up to run by itself
   * (a time, or no permission prompts) is not changed by an agent.
   */
  function shown(id, { prompt, cli }) {
    const r = page(id).refresh;
    const next = { ...r, pending: false };
    if (prompted(prompt) && !r.schedule && !r.yolo) Object.assign(next, { prompt: prompted(prompt), cli });
    put(id, next);
  }

  /** What the user set on the page. A time that has passed today counts from tomorrow. */
  function save(id, { prompt, cli, yolo, schedule }, now = new Date()) {
    const r = page(id).refresh;
    const s = cleanSchedule(schedule);
    if (!CLIS.includes(cli)) throw new Error('Unknown CLI: ' + cli);
    if (s && !prompted(prompt)) throw new Error('A schedule needs a prompt');
    const next = { ...r, prompt: prompted(prompt), cli, yolo: !!yolo, schedule: s, server: serverId() };
    if (s && JSON.stringify(s) !== JSON.stringify(r.schedule)) {
      next.day = s.type === 'daily' && passed(s.time, now) ? day(now) : '';
      next.ran = s.type === 'every' ? +now : r.ran;
    }
    put(id, next);
  }

  function start(id, now = new Date()) {
    const doc = page(id), r = doc.refresh;
    if (!r.prompt) throw new Error('The page has no prompt yet');
    const task = `# Build a page of Glaring again\n\nThe page "${doc.title}" is to be updated with what is true now. `
      + `Get the current one with the tool read_page, keep its layout unless the task says otherwise, and show the new one with show_page `
      + `under exactly the title "${doc.title}". Do not ask questions.\n\n## Task\n\n${r.prompt}\n`;
    const run = bots.prepare({ cli: r.cli, rights: r.yolo ? 'full' : 'ask', task, now });
    if (r.tab) drop(r.tab);
    const tab = open({ cwd: doc.dir, shell: r.cli, title: '↻ ' + doc.title, task: run });
    put(id, { ...r, tab, pending: true, ran: +now, day: r.schedule?.type === 'daily' && passed(r.schedule.time, now) ? day(now) : r.day });
  }

  function tick(now = new Date()) {
    for (const doc of store().docs()) {
      const r = doc.refresh, s = r.schedule;
      if (!s || r.server !== serverId() || busy(r, +now)) continue;
      const due = s.type === 'every' ? now - (r.ran || 0) >= s.minutes * 60000 : passed(s.time, now) && r.day !== day(now);
      if (!due) continue;
      try { start(doc.id, now); } catch (e) {
        // Not tried again every minute.
        put(doc.id, { ...r, ran: +now, day: day(now) });
        console.error(`Glaring: page ${doc.title}: ${e.message}`);
      }
    }
  }

  return { ownerOf, shown, save, start, tick };
}

module.exports = { createPageRefresh };
