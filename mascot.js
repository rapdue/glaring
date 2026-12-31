// Hidden CLI quips for the Glaring cat mascot: runs an installed AI CLI headlessly (no PTY tab,
// no window, read-only / no tools) to produce one short cheeky remark about finished jobs or idle
// tabs. Only short metadata (page name, tab title, event) is sent — never terminal output.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const WIN = process.platform === 'win32';
const MODEL_RE = /^[A-Za-z0-9._:/-]{1,80}$/;
const TIMEOUT_MS = 25000;
const MAX_QUIP = 180;

const MODEL_PRESETS = {
  claude: ['haiku', 'sonnet', 'claude-haiku-4-5', 'claude-sonnet-4-6'],
  codex: ['gpt-5.4-mini', 'gpt-5.4', 'o4-mini'],
  copilot: ['gpt-4.1', 'claude-haiku-4.5', 'gpt-5-mini'],
  agy: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  opencode: ['anthropic/claude-haiku-4-5', 'openai/gpt-4.1-mini'],
};

const CLIS = Object.keys(MODEL_PRESETS);
const DEFAULT_KEYWORDS = ['TODO', 'FIXME', 'HACK', 'temp fix', 'workaround', 'quickfix', 'XXX'];
const TASK_ID_RE = /\b([A-Z]{2,8}-\d{1,6}|AB#\d{1,6})\b|(?<![A-Za-z0-9_])(#\d{1,6})\b/;

const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Parses comma-separated or array keywords into a clean, safe list. */
function parseKeywords(input) {
  const raw = Array.isArray(input) ? input : String(input || '').split(/[,\n;]+/);
  const list = raw
    .map(k => String(k || '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 30))
    .filter(k => k.length >= 2);
  const uniq = [...new Map(list.map(k => [k.toLowerCase(), k])).values()].slice(0, 15);
  return uniq.length ? uniq : DEFAULT_KEYWORDS;
}

const safeMeta = (v, max = 60) =>
  String(v || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[`$"\\|&;<>]/g, '')
    .trim()
    .slice(0, max);

const SECRET_FILE = /(^|[\\/])(\.env(\.|$)|.*(secret|token|key|cred|password).*|.*\.(pem|p12|pfx|crt)$)/i;

const gitQuick = (cwd, args) => new Promise(resolve => {
  execFile('git', args, { cwd, timeout: 1500, maxBuffer: 64 * 1024, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1' } },
    (err, out) => resolve(err ? '' : String(out || '').trim()));
});

/**
 * Fast, 100% local static scan of a repo for harmless keywords (TODO, temp fix, HACK, ...) and
 * optional ticket/task IDs (e.g. PRO-42, #123). Zero AI/network, excludes secrets/lockfiles.
 */
async function scanLocalFacts(dir, keywordsInput) {
  const cwd = String(dir || '').trim();
  if (!cwd) return null;
  try { if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) return null; } catch { return null; }
  const keywords = parseKeywords(keywordsInput);
  const pattern = '(' + keywords.map(escapeRegex).join('|') + ')';
  const matchRe = new RegExp(`(${keywords.map(escapeRegex).join('|')})`, 'i');

  const [branch, status, grep] = await Promise.all([
    gitQuick(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']),
    gitQuick(cwd, ['status', '--short']),
    gitQuick(cwd, ['grep', '-n', '-i', '-I', '-E', pattern, '--', ':(exclude)*.min.*', ':(exclude)*lock*']),
  ]);
  if (!branch && !status && !grep) return null;
  const files = status
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => l.slice(2).trim().replace(/^"|"$/g, ''))
    .filter(f => f && !SECRET_FILE.test(f));

  const todos = [];
  const counts = {};
  for (const row of grep.split(/\r?\n/)) {
    const m = /^([^:]+):(\d+):(.*)$/.exec(row);
    if (!m) continue;
    const [, file, line, body] = m;
    if (SECRET_FILE.test(file)) continue;
    const km = matchRe.exec(body);
    if (!km) continue;
    const matched = keywords.find(k => k.toLowerCase() === km[1].toLowerCase()) || km[1];
    counts[matched] = (counts[matched] || 0) + 1;
    const taskMatch = TASK_ID_RE.exec(body);
    const task = taskMatch ? (taskMatch[1] || taskMatch[2] || '') : '';
    if (todos.length < 30) {
      todos.push({ file: safeMeta(path.basename(file), 35), line: Number(line), tag: matched, task });
    }
  }

  return {
    repo: safeMeta(path.basename(cwd), 35),
    branch: safeMeta(branch, 40),
    dirtyCount: files.length,
    dirtyFiles: files.slice(0, 5).map(f => safeMeta(path.basename(f), 35)),
    counts,
    todos,
  };
}

/**
 * Harmless summary containing ONLY keyword counts, optional task numbers (e.g. PRO-42, #123), and
 * dirty file count — NO source code, NO filenames, NO commit text. Safe to send to any AI CLI.
 */
function harmlessSummary(facts) {
  if (!facts) return '';
  const parts = [];
  const entries = Object.entries(facts.counts || {}).sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (entries.length) {
    parts.push('Gefundene Marker: ' + entries.map(([k, n]) => `${n}x ${k}`).join(', '));
  }
  const tasks = [...new Set((facts.todos || []).map(t => t.task).filter(Boolean))].slice(0, 3);
  if (tasks.length) parts.push('Offene Task-Nummern: ' + tasks.join(', '));
  if (facts.dirtyCount) parts.push(`${facts.dirtyCount} uncommittete Dateien`);
  return parts.join('; ');
}

/** Collects a tiny, fast, secret-safe git summary of a folder so quips can roast the actual code. */
async function codeContext(dir, keywordsInput) {
  const cwd = String(dir || '').trim();
  if (!cwd) return '';
  const [facts, log] = await Promise.all([
    scanLocalFacts(cwd, keywordsInput),
    gitQuick(cwd, ['log', '-n', '2', '--pretty=format:%s']),
  ]);
  if (!facts && !log) return '';

  let snippet = '';
  const status = await gitQuick(cwd, ['status', '--short']);
  const firstFile = status
    .split(/\r?\n/)
    .map(l => l.trim().slice(2).trim().replace(/^"|"$/g, ''))
    .find(f => f && !SECRET_FILE.test(f));
  if (firstFile) {
    const diff = await gitQuick(cwd, ['diff', '--unified=0', '--no-color', '--', firstFile]);
    const interesting = diff
      .split(/\r?\n/)
      .filter(l => l.startsWith('+') && !l.startsWith('+++'))
      .map(l => l.slice(1).trim())
      .filter(l => l.length >= 6 && l.length <= 100 && !/(token|secret|password|apikey|api_key)/i.test(l))
      .slice(0, 3);
    if (interesting.length) snippet = interesting.join(' | ').slice(0, 220);
  }

  const parts = [];
  if (facts?.repo) parts.push(`Repo: ${facts.repo}`);
  if (facts?.branch) parts.push(`Branch: ${facts.branch}`);
  if (facts?.dirtyCount) parts.push(`Geänderte Dateien (${facts.dirtyCount}): ${facts.dirtyFiles.join(', ')}`);
  if (facts?.todos?.length) {
    const t = facts.todos[Math.floor(Math.random() * facts.todos.length)];
    parts.push(`${t.tag} in ${t.file}:${t.line}${t.task ? ` (${t.task})` : ''}`);
  }
  if (log) parts.push(`Letzte Commits: ${safeMeta(log.split(/\r?\n/).slice(0, 2).join(' / '), 120)}`);
  if (snippet) parts.push(`Code-Ausschnitt: ${safeMeta(snippet, 220)}`);
  return parts.join('; ');
}

const cleanModel = v => {
  const s = String(v || '').trim();
  return MODEL_RE.test(s) ? s : '';
};

const stripAnsi = s => String(s || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');

/** Extracts one short clean line from a CLI's stdout. */
function cleanQuip(raw) {
  const lines = stripAnsi(raw)
    .replace(/\r/g, '')
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && !/^(thinking|thought|tokens|cost|usage|session|model)\b[: ]/i.test(l));
  let text = (lines[lines.length - 1] || lines[0] || '').trim();
  // Prefer the first substantive line if multiple short lines were emitted.
  if (lines.length > 1 && lines[0].length >= 12 && lines[0].length <= MAX_QUIP && !/^[-*>#]/.test(lines[0])) {
    text = lines[0];
  }
  text = text.replace(/^["'„“«»`]+|["'„“«»`]+$/g, '').replace(/\s+/g, ' ').trim();
  if (text.length > MAX_QUIP) text = text.slice(0, MAX_QUIP - 1).trimEnd() + '…';
  return text;
}

/** Builds a short single-turn prompt for the mascot's remark. */
function buildPrompt({ event = 'done', pageName = '', tabTitle = '', count = 1, lang = 'en', tone = 'cheeky', code = '', project = '' } = {}) {
  const de = lang === 'de';
  const page = safeMeta(pageName, 40);
  const tab = safeMeta(tabTitle, 50);
  const n = Math.max(1, Math.min(99, Number(count) || 1));
  const proj = safeMeta(project, 40);
  // Counts and file names mean nothing without saying where they are.
  const where = code && proj ? (de ? ` Der Code-Kontext gehört zum Projekt "${proj}": nenne das Projekt im Satz, wenn du etwas daraus erwähnst.` : ` The code context belongs to the project "${proj}": name the project whenever you mention anything from it.`) : '';
  const codeHint = code ? (de ? ` Aktueller Code-Kontext: ${code}. Beziehe dich konkret und witzig auf diesen Code, Dateinamen, Branch oder Commit!` : ` Current code context: ${code}. Reference this actual code, filename, branch, or commit wittily!`) : '';

  const toneDesc = {
    cheeky: de
      ? 'rotzig-freche, faule, vorlaute schwarze Katze mit goldenen Augen (Stil: "Machst du auch noch was selbst?", "Fauler Sack, klick endlich!", freche Code-Roasts)'
      : 'brash, cheeky, loud-mouthed black cat with golden glaring eyes (vibe: "Do you even code yourself anymore?", witty code roasts)',
    sarcastic: de
      ? 'trocken-sarkastische, leicht genervte schwarze Entwickler-Katze'
      : 'dry, sarcastic, mildly unimpressed black developer cat',
    motivating: de
      ? 'gut gelaunte, frech-motivierende schwarze Katze'
      : 'upbeat, playfully motivating black cat',
  }[tone] || (de ? 'rotzig-freche schwarze Katze' : 'cheeky black cat');

  let situation;
  if (event === 'needs') {
    situation = !page && tab
      ? de ? `Der Tab "${tab}" wartet dringend auf eine Antwort vom User.` : `The tab "${tab}" urgently needs the user's input.`
      : de
      ? `Die Page "${page || 'ein Tab'}" wartet dringend auf eine Antwort vom User${tab ? ` (Tab: "${tab}")` : ''}.`
      : `The page "${page || 'a tab'}" urgently needs the user's input${tab ? ` (tab: "${tab}")` : ''}.`;
  } else if (event === 'done') {
    situation = !page && tab
      ? de ? `Im Tab "${tab}" ${n > 1 ? `und ${n - 1} weiteren sind Jobs` : 'ist ein Job'} fertig geworden. Mach den User darauf aufmerksam.` : `${n > 1 ? `${n} jobs have` : 'A job has'} finished, one in the tab "${tab}". Get the user's attention.`
      : de
      ? `Auf der Page "${page || 'einer anderen Page'}" ${n > 1 ? `sind ${n} Jobs` : 'ist ein Job'} fertig geworden${tab ? ` (Tab: "${tab}")` : ''}. Mach den User darauf aufmerksam.`
      : `On page "${page || 'another page'}", ${n > 1 ? `${n} jobs have` : 'a job has'} finished${tab ? ` (tab: "${tab}")` : ''}. Get the user's attention.`;
  } else if (event === 'poke') {
    situation = de
      ? 'Der User hat dich gerade angeklickt/angestupst. Gib einen kurzen frechen Spruch zurück.'
      : 'The user just poked/clicked you. Reply with a short cheeky remark.';
  } else if (event === 'test') {
    situation = de
      ? 'Der User testet gerade deine Sprüche in den Einstellungen. Sag kurz Hallo mit einem frechen Entwickler-Spruch.'
      : 'The user is testing your quips in settings. Say hi with one cheeky developer remark.';
  } else {
    situation = de
      ? 'Der User sitzt seit 10 Sekunden reglos vor der Terminal-App Glaring. Mach einen kurzen, frechen Spruch über sein Projekt oder seinen Code.'
      : 'The user has been sitting motionless in front of the Glaring terminal app for 10 seconds. Make one short, witty remark roasting their project or code.';
  }

  return de
    ? `Du bist das Glaring-Maskottchen: eine ${toneDesc}. ${situation}${codeHint}${where} Antworte mit GENAU EINEM kurzen, witzigen Satz auf Deutsch (max. 130 Zeichen). Keine Anführungszeichen, keine Erklärung, keine Emojis am Anfang.`
    : `You are the Glaring mascot: a ${toneDesc}. ${situation}${codeHint}${where} Reply with EXACTLY ONE short, funny sentence in English (max 130 chars). No quotes, no explanation, no leading emojis.`;
}

/**
 * Returns { bin, args, stdin } for running an AI CLI headlessly without tools or session history.
 * When `stdin` is set, the prompt is piped to stdin instead of passed on the command line.
 */
function buildCommand(cli, model, prompt) {
  const m = cleanModel(model);
  if (cli === 'claude') {
    return {
      bin: 'claude',
      args: ['-p', '--no-session-persistence', '--tools', '', ...(m ? ['--model', m] : [])],
      stdin: prompt,
    };
  }
  if (cli === 'codex') {
    return {
      bin: 'codex',
      args: ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', ...(m ? ['-m', m] : []), '-'],
      stdin: prompt,
    };
  }
  if (cli === 'copilot') {
    return {
      bin: 'copilot',
      args: ['-p', prompt, '--deny-tool=shell', '--deny-tool=write', ...(m ? ['--model', m] : [])],
      stdin: null,
    };
  }
  if (cli === 'agy') {
    return {
      bin: 'agy',
      args: ['-p', prompt, ...(m ? ['--model', m] : [])],
      stdin: null,
    };
  }
  if (cli === 'opencode') {
    return {
      bin: 'opencode',
      args: ['run', ...(m ? ['-m', m] : []), prompt],
      stdin: null,
    };
  }
  throw new Error('Unknown CLI: ' + cli);
}

/** Default hidden process runner: windowsHide, no inherited Claude nesting lock, hard timeout. */
function runHidden({ bin, args, stdin }, timeout = TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, NO_COLOR: '1' };
    delete env.CLAUDECODE;
    delete env.CLAUDE_CODE_ENTRYPOINT;
    // Never let a hidden mascot CLI call fire Glaring's agent hooks or MCP on an unrelated tab.
    delete env.GLARING_HOOK_URL;
    delete env.GLARING_HOOK_TOKEN;
    delete env.GLARING_TAB;
    delete env.GLARING_MCP_URL;
    // On Windows, npm-installed CLIs are .cmd shims which require shell: true unless resolved.
    // We use spawn with windowsHide: true and pass prompt via stdin whenever possible.
    const ch = spawn(bin, args, {
      cwd: os.tmpdir(),
      env,
      shell: WIN,
      windowsHide: true,
      stdio: [stdin !== null ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    let out = '', err = '', done = false;
    const finish = (e, val) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (e) reject(e); else resolve(val);
    };
    const timer = setTimeout(() => {
      try { ch.kill(); } catch {}
      finish(new Error(`${bin} timed out after ${Math.round(timeout / 1000)}s`));
    }, timeout);
    ch.stdout.on('data', d => { if (out.length < 256 * 1024) out += d.toString('utf8'); });
    ch.stderr.on('data', d => { if (err.length < 64 * 1024) err += d.toString('utf8'); });
    ch.on('error', e => finish(new Error(e.code === 'ENOENT' ? `${bin} is not installed` : e.message)));
    ch.on('close', code => {
      if (code && !out.trim()) finish(new Error(stripAnsi(err).trim().slice(0, 300) || `${bin} exited with ${code}`));
      else finish(null, out);
    });
    if (stdin !== null && ch.stdin) {
      ch.stdin.on('error', () => {});
      ch.stdin.end(stdin + '\n');
    }
  });
}

function createMascot({ hasCmd, run = runHidden }) {
  let inflight = false;

  async function installedClis() {
    const out = [];
    for (const cli of CLIS) {
      if (await hasCmd(cli)) out.push(cli);
    }
    return out;
  }

  async function info() {
    return { installed: await installedClis(), presets: MODEL_PRESETS };
  }

  async function quip(params = {}) {
    const isTest = params.event === 'test';
    if (inflight && !isTest) return { ok: false, busy: true };
    const installed = await installedClis();
    let cli = String(params.cli || '').trim();
    if (!cli || !CLIS.includes(cli)) cli = installed[0] || '';
    if (!cli) throw new Error('No supported AI CLI installed');
    if (!installed.includes(cli)) throw new Error(`${cli} is not installed`);
    const model = cleanModel(params.model);
    let code = '';
    const ctxMode = params.contextMode || (params.dir ? 'keywords' : 'off');
    if (ctxMode === 'keywords') {
      const facts = params.facts || (params.dir ? await scanLocalFacts(params.dir, params.keywords) : null);
      code = harmlessSummary(facts);
    } else if (ctxMode === 'full' && params.dir) {
      code = await codeContext(params.dir, params.keywords);
    }
    const prompt = buildPrompt({ ...params, code });
    const cmd = buildCommand(cli, model, prompt);

    inflight = true;
    const t0 = Date.now();
    try {
      const raw = await run(cmd);
      const text = cleanQuip(raw);
      if (!text) throw new Error(`${cli} returned an empty response`);
      return { ok: true, text, cli, model, ms: Date.now() - t0 };
    } finally {
      inflight = false;
    }
  }

  return { info, quip, scan: scanLocalFacts };
}

module.exports = { createMascot, buildPrompt, buildCommand, cleanQuip, cleanModel, codeContext, scanLocalFacts, harmlessSummary, parseKeywords, DEFAULT_KEYWORDS, MODEL_PRESETS, CLIS };
