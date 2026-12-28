// Program Status Protocol (OSC 7501): a CLI tells its state in its output, and what it waits for.
// https://www.superlogical.com/rex/docs/build/program-status
// The server reads it (so it is right without an open window) and is the one terminal that answers
// the support query. Everything here is untrusted text of whatever runs in the tab.

const OSC = '\x1b]7501;';
const PROMPT = '\x1b]9;9;'; // a shell prompt is back (shell-cwd.js)
const MAX = 4096; // whole sequence, bytes
const DA1 = ['\x1b[c', '\x1b[0c'];
// Answers: protocol supported, and the device attributes xterm.js would give.
const SUPPORTED = '\x1b]7501;?\x1b\\';
const DA1_REPLY = '\x1b[?1;2c';
// Other requests a terminal answers. Only one window may get them, and a replay none: each answer
// is typed into the program.
const QUERIES = /\x1b\[>0?c|\x1b\[\??[56]n|\x1b\[\??\d*\$p|\x1b\](?:1[012]|4;\d+);\?(?:\x07|\x1b\\)|\x1bP\$q[^\x1b]*\x1b\\/g;
const withoutQueries = data => data.replace(QUERIES, '');

// With no window there is nobody to say where the cursor is (CSI 6n) or that the terminal is there
// (CSI 5n), and a program may wait for it. The system's ConPTY answered these itself.
const REPORT_REQUESTS = /\x1b\[(\??)([56])n/g;
const unattendedReplies = data => Array.from(data.matchAll(REPORT_REQUESTS), ([, q, n]) => (n === '6' ? `\x1b[${q}1;1R` : '\x1b[0n')).join('');

const STATES = ['idle', 'working', 'done', 'blocked', 'error', 'clear'];
const KINDS = ['permission', 'question', 'auth'];
const utf8 = new TextDecoder('utf-8', { fatal: true });

// null: not base64 UTF-8 text without control characters.
function textOf(b64) {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.replace(/=+$/, '').length % 4 === 1) return null;
  try {
    const text = utf8.decode(Buffer.from(b64, 'base64'));
    return /[\x00-\x1f\x7f-\x9f]/.test(text) ? null : text;
  } catch { return null; }
}

/** The report in the part after "7501;", or null when it is to be ignored. */
function parseReport(payload) {
  const pairs = new Map();
  for (const pair of payload.split(':')) {
    const at = pair.indexOf('=');
    if (at > 0) pairs.set(pair.slice(0, at), pair.slice(at + 1));
  }
  const state = pairs.get('state');
  if (!STATES.includes(state)) return null;
  const id = pairs.get('id') ?? '';
  if (id && !/^[^/]+(\/[^/]+)*$/.test(id)) return null;
  const report = { state, id, app: pairs.get('app') || '', kind: state === 'blocked' && KINDS.includes(pairs.get('kind')) ? pairs.get('kind') : '' };
  for (const key of ['msg', 'title']) {
    const text = textOf(pairs.get(key) ?? '');
    if (text === null) return null;
    report[key] = text;
  }
  return report;
}

/**
 * Takes the reports, the support query and DA1 requests out of a pty's output. feed() returns the
 * rest (for the windows) and what was found, in order. A sequence cut off at the end of a chunk is
 * held back for the next one.
 */
function createStatusReader() {
  let held = '';
  return {
    feed(chunk) {
      const text = held + chunk, events = [];
      let out = '', done = 0, i = text.indexOf('\x1b');
      held = '';
      // Leaves text[from..to] out of the output.
      const cut = (from, to) => { out += text.slice(done, from); done = to; };
      for (; i >= 0; i = text.indexOf('\x1b', i + 1)) {
        if (text.startsWith(OSC, i)) {
          const found = /[\x07\x18\x1a\x1b]/g;
          found.lastIndex = i + OSC.length;
          const end = found.exec(text);
          if (!end || (end[0] === '\x1b' && end.index + 1 === text.length)) {
            if (text.length - i >= MAX) continue;
            cut(i, text.length); held = text.slice(i); break;
          }
          const st = end[0] === '\x1b' && text[end.index + 1] === '\\';
          if (end[0] !== '\x07' && !st) continue; // broken off: not ours
          const next = end.index + (st ? 2 : 1), payload = text.slice(i + OSC.length, end.index);
          cut(i, next);
          if (payload === '?') events.push({ type: 'query' });
          else if (Buffer.byteLength(text.slice(i, next)) <= MAX) {
            const report = parseReport(payload);
            if (report) events.push({ type: 'report', report });
          }
          continue;
        }
        const da1 = DA1.find(s => text.startsWith(s, i));
        if (da1) { cut(i, i + da1.length); events.push({ type: 'da1' }); continue; }
        if (text.startsWith(PROMPT, i)) { events.push({ type: 'prompt' }); continue; }
        if (text.length - i > 16) continue;
        const tail = text.slice(i);
        // The start of one of the above, or of another request a terminal answers.
        if (OSC.startsWith(tail) || PROMPT.startsWith(tail) || /^\x1b(\[[?>]?\d*\$?)?$/.test(tail)) { cut(i, text.length); held = tail; break; }
      }
      return { out: out + text.slice(done), events };
    },
  };
}

/** The records of one terminal. The root has the id ''; "a/b" is a child of "a". */
function createRecords() {
  const records = new Map(); // oldest report first
  const ancestors = id => { const parts = id.split('/'); return parts.map((_, i) => parts.slice(0, parts.length - 1 - i).join('/')); };
  return {
    apply(report) {
      const { id } = report;
      if (report.state === 'clear') {
        for (const key of [...records.keys()]) if (!id || key === id || key.startsWith(id + '/')) records.delete(key);
        return;
      }
      records.delete(id);
      records.set(id, report);
      if (records.size > 100) records.delete(records.keys().next().value);
    },
    /** The process ended or the shell is back: nothing runs or waits any more. */
    dropRunning() {
      for (const [id, r] of records) if (r.state === 'working' || r.state === 'blocked') records.delete(id);
    },
    clear: () => records.clear(),
    /** The record the tab shows, or null: one that waits, one that works, else the root's. */
    current() {
      const list = [...records.values()].reverse();
      const of = state => list.find(r => r.state === state);
      const r = of('blocked') || of('working') || records.get('') || of('error') || of('done') || of('idle');
      if (!r) return null;
      const app = [r.id, ...(r.id ? ancestors(r.id) : [])].map(id => records.get(id)?.app).find(Boolean) || '';
      return { ...r, app };
    },
  };
}

module.exports = { createStatusReader, createRecords, parseReport, withoutQueries, unattendedReplies, SUPPORTED, DA1_REPLY };
