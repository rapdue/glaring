// What the subagent adapters (subagents-*.js) share: following a growing JSONL log without reading it
// again each time, and the entries of a subagent's activity, both limited in size.
const fs = require('fs');

const CHUNK = 1 << 20;
const MAX_LINE = 8 << 20; // a longer line is left out
const MAX_FILES = 300; // logs remembered
const MAX_ENTRIES = 400; // kept per subagent, the newest
const LIMITS = { prompt: 20000, text: 20000, answer: 20000, tool: 300, result: 1000 };

/**
 * follow(file, init, apply, {tail}): applies every JSON line of the file that is new since the last
 * call to the data made by init(), and returns {data, mtime, born}; null when the file is gone.
 * tail: of a file larger than this, only the end is read at first (data.truncated).
 */
function createFollower() {
  const files = new Map();
  return function follow(file, init, apply, { tail = 0 } = {}) {
    let st;
    try { st = fs.statSync(file); } catch { files.delete(file); return null; }
    let c = files.get(file);
    if (!c || st.size < c.offset) {
      c = { offset: 0, rest: [], restLength: 0, skip: false, data: init() };
      if (tail && st.size > tail) { c.offset = st.size - tail; c.skip = true; c.data.truncated = true; }
    }
    if (st.size > c.offset) {
      let fd;
      try {
        fd = fs.openSync(file, 'r');
        const buf = Buffer.alloc(Math.min(CHUNK, st.size - c.offset));
        while (c.offset < st.size) {
          const n = fs.readSync(fd, buf, 0, Math.min(buf.length, st.size - c.offset), c.offset);
          if (!n) break;
          c.offset += n;
          let from = 0;
          for (let at; (at = buf.indexOf(10, from)) >= 0 && at < n; from = at + 1) {
            const line = c.rest.length ? Buffer.concat([...c.rest, buf.subarray(from, at)]) : buf.subarray(from, at);
            c.rest = []; c.restLength = 0;
            if (c.skip) { c.skip = false; continue; } // the first line read may be a part of one
            if (line.length > MAX_LINE || !line.length) continue;
            try { apply(c.data, JSON.parse(line.toString('utf8'))); } catch {}
          }
          // The line still being written (or longer than a chunk).
          if (from < n) {
            c.restLength += n - from;
            if (c.restLength > MAX_LINE) { c.rest = []; c.restLength = 0; c.skip = true; }
            else c.rest.push(Buffer.from(buf.subarray(from, n)));
          }
        }
      } catch {} finally { if (fd !== undefined) fs.closeSync(fd); }
    }
    files.delete(file);
    files.set(file, c);
    if (files.size > MAX_FILES) files.delete(files.keys().next().value);
    return { data: c.data, mtime: st.mtimeMs, born: st.birthtimeMs };
  };
}

const newLog = () => ({ entries: [], seq: 0, truncated: false, startedAt: 0, lastAt: 0 });

const clip = (s, max) => (s.length > max ? s.slice(0, max) + ' …' : s);
const time = v => (typeof v === 'number' ? v : Date.parse(v || '') || 0);

/** Adds an entry: kind prompt | text | tool | result; {name, error} as they apply. */
function add(log, kind, text, at, extra = {}) {
  const when = time(at);
  if (when) { log.startedAt ||= when; log.lastAt = Math.max(log.lastAt, when); }
  text = clip(String(text ?? '').trim(), LIMITS[kind] || 1000);
  if (!text && kind === 'text') return;
  log.entries.push({ seq: ++log.seq, kind, text, at: when, ...extra });
  if (log.entries.length > MAX_ENTRIES) { log.entries.shift(); log.truncated = true; }
}

// The argument of a tool call that says what it does.
const TELLING = ['command', 'cmd', 'CommandLine', 'file_path', 'path', 'Path', 'pattern', 'query', 'url', 'description', 'Message', 'message', 'prompt', 'skill'];
// Antigravity writes every argument as JSON of its own.
const unquote = v => { if (typeof v === 'string' && /^".*"$/s.test(v)) try { return JSON.parse(v); } catch {} return v; };

/** The arguments of a tool call, short. */
function brief(args) {
  if (typeof args === 'string') try { const o = JSON.parse(args); if (o && typeof o === 'object') args = o; } catch {}
  if (!args || typeof args !== 'object') return String(args ?? '');
  const key = TELLING.find(k => args[k] !== undefined && args[k] !== '');
  const v = unquote(key ? args[key] : args);
  return typeof v === 'string' ? v : JSON.stringify(v);
}

/** The text of a message's content: a string, or blocks with text. */
const textOf = c => (typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => (typeof x?.text === 'string' ? x.text : '')).filter(Boolean).join('\n') : '');

// Ids become parts of file names: nothing but these.
const safeId = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{4,80}$/.test(v) ? v : '');

const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const readDir = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };

module.exports = { createFollower, newLog, add, brief, textOf, time, safeId, readJson, readDir };
