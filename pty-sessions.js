const fs = require('fs');
const os = require('os');
const { folderOf, startFolder } = require('./agent-folder');
const { withCwdReport, reportedCwd } = require('./shell-cwd');
const { createStatusReader, createRecords, withoutQueries, unattendedReplies, SUPPORTED, DA1_REPLY } = require('./program-status');

const SCROLLBACK_MAX = 120000;
const SCROLLBACK_KEEP = 100000;
// Flow control: unsent output (bytes) at which a pty is paused, and below which it is read again.
const FLOW_HIGH = 512 * 1024;
const FLOW_LOW = 128 * 1024;

const GIT_BASH_PATHS = ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe'];
const findGitBash = (exists = fs.existsSync) => GIT_BASH_PATHS.find(p => exists(p));

// One row per shell the console can open. `probe`: command that must exist for the
// shell to be offered (null = always offered). `launch(ctx)`: program + args to spawn.
// AI CLIs run inside a shell that stays open after they exit (pwsh -NoExit on Windows,
// `exec <shell>` after the CLI elsewhere), so the tab stays usable.
const SAFE_ID = /^[A-Za-z0-9._-]+$/;
const resumeArgs = (resume, resumeFlag, continueFlag) =>
  resume === '__last__' ? ` ${continueFlag}` : (resume && SAFE_ID.test(resume) ? ` ${resumeFlag} ${resume}` : '');
// Glaring's MCP server (questions, pages and handovers, mcp.js), for this run of the CLI only: its
// configuration is not touched, and its tools need no permission prompt. mcp: what server.js has set up
// ({ claude: file, copilot: file, codex: url, opencode: true }); each CLI gets its arguments from that.
// The tools are arguments of their own: PowerShell would read a comma as a list.
const GLARING_TOOLS = ['ask_user', 'show_page', 'read_page', 'list_agents', 'plan_handoff', 'handoff'].map(t => 'mcp__glaring__' + t);
const claudeMcp = ({ claude }) => (claude ? ['--mcp-config', claude, '--allowedTools', ...GLARING_TOOLS] : []);
const copilotMcp = ({ copilot }) => (copilot ? ['--additional-mcp-config', '@' + copilot, '--allow-tool=glaring'] : []);
// Codex has no file for one run: settings, the token and the tab by the names of their variables.
const codexMcp = ({ codex }) => (codex ? [
  `url=${codex}`, 'env_http_headers.x-glaring-token=GLARING_HOOK_TOKEN', 'env_http_headers.x-glaring-tab=GLARING_TAB',
  'default_tools_approval_mode=approve', 'tool_timeout_sec=86400',
].flatMap(v => ['-c', 'mcp_servers.glaring.' + v]) : []);
// OpenCode reads the file OPENCODE_CONFIG names (server.js). Without its shared background server,
// which has neither that nor the tab.
const opencodeMcp = ({ opencode }) => (opencode ? ['--standalone'] : []);
// yoloFlag: runs the CLI without permission prompts; only where a CLI has one here is `yolo` honoured.
// A bot's run (bots.js): the prompt goes first, several of the flags take every word after them.
const quoted = (quote, args) => args.map(a => ' ' + (/^[A-Za-z0-9._=:\/\\-]+$/.test(a) && !a.includes(',') ? a : quote(a))).join('');
const psQuote = a => `'${a.replace(/'/g, "''")}'`;
const shQuote = a => `'${a.replace(/'/g, "'\\''")}'`;
const cliShell = (id, name, icon, cmd, resumeFlag = '--resume', continueFlag = '--continue', yoloFlag = '', always = '', mcpArgs = () => []) => ({
  id, name, icon, probe: cmd,
  // via 'cmd': in cmd, which starts much faster than PowerShell; the tab is a cmd after the CLI ends.
  launch: ({ resume, yolo, mcp, ps = 'pwsh.exe', via, bot } = {}) => {
    const head = `${cmd}${always}${yolo && yoloFlag ? ' ' + yoloFlag : ''}`, tail = resumeArgs(resume, resumeFlag, continueFlag);
    const extra = mcpArgs(mcp || {});
    // For cmd the file is an argument of its own: node-pty quotes it, cmd does not read \" inside one.
    if (via === 'cmd' && !bot) return { file: 'cmd.exe', args: ['/k', ...(extra.length ? [...head.split(' '), ...extra, ...tail.split(' ').filter(Boolean)] : [head + tail])] };
    const tools = quoted(psQuote, extra);
    const own = bot ? [quoted(psQuote, bot.prompt), quoted(psQuote, bot.flags)] : ['', ''];
    return { file: ps, args: ['-NoLogo', '-NoExit', '-Command', `Write-Host ""; ${cmd}${own[0]}${head.slice(cmd.length)}${own[1]}${tools}${tail}`] };
  },
  launchUnix: ({ resume, yolo, mcp, sh, bot } = {}) => {
    const own = bot ? [quoted(shQuote, bot.prompt), quoted(shQuote, bot.flags)] : ['', ''];
    const tools = quoted(shQuote, mcpArgs(mcp || {}));
    return { file: sh, args: ['-ilc', `echo; ${cmd}${own[0]}${always}${yolo && yoloFlag ? ' ' + yoloFlag : ''}${own[1]}${tools}${resumeArgs(resume, resumeFlag, continueFlag)}; exec "${sh}" -il`] };
  },
});
const AGENT_DEFS = [
  cliShell('claude', 'Claude Code', '✦', 'claude', '--resume', '--continue', '', '', claudeMcp),
  cliShell('agy', 'Antigravity (agy)', '✦', 'agy', '--conversation', '--continue'),
  cliShell('copilot', 'GitHub Copilot', '⬡', 'copilot', '--resume', '--continue', '--yolo', '', copilotMcp),
  // Without its shared background server: hooks run in that server, which does not know the tab.
  cliShell('codex', 'OpenAI Codex', '◎', 'codex', 'resume', 'resume --last', '', ' --no-daemon', codexMcp),
  cliShell('opencode', 'OpenCode', '◇', 'opencode', '--session', '--continue', '', '', opencodeMcp),
];
const SHELL_DEFS = [
  { id: 'pwsh', name: 'PowerShell (pwsh)', icon: '>_', probe: 'pwsh.exe', launch: ({ ps = 'pwsh.exe' } = {}) => ({ file: ps, args: ['-NoLogo'] }) },
  { id: 'powershell', name: 'Windows PowerShell', icon: '>_', probe: null, launch: () => ({ file: 'powershell.exe', args: ['-NoLogo'] }) },
  { id: 'cmd', name: 'Command Prompt (cmd)', icon: 'c:', probe: null, launch: () => ({ file: 'cmd.exe', args: [] }) },
  { id: 'bash', name: 'Git Bash', icon: '$_', probe: 'bash.exe', alsoOk: ctx => !!findGitBash(ctx.exists),
    launch: ctx => ({ file: findGitBash(ctx.exists) || 'bash.exe', args: ['--login', '-i'] }) },
  { id: 'wsl', name: 'WSL', icon: '🐧', probe: 'wsl.exe', launch: () => ({ file: 'wsl.exe', args: [] }) },
  ...AGENT_DEFS,
];

// Linux / macOS: the user's login shell first, then other shells that are installed.
// `shell` is the default id there; Windows ids such as pwsh fall back to it unless pwsh is installed.
const loginShell = ({ env = process.env, exists = fs.existsSync } = {}) =>
  (env.SHELL && exists(env.SHELL) ? env.SHELL : exists('/bin/bash') ? '/bin/bash' : '/bin/sh');
const onPath = (cmd, { env = process.env, exists = fs.existsSync } = {}) =>
  String(env.PATH || '').split(':').filter(Boolean).some(d => exists(d.replace(/\/+$/, '') + '/' + cmd));
const UNIX_SHELL_DEFS = [
  { id: 'shell', name: ctx => `Shell (${loginShell(ctx).split('/').pop()})`, icon: '$_', probe: null, launch: ctx => ({ file: loginShell(ctx), args: ['-il'] }) },
  { id: 'bash', name: 'Bash', icon: '$_', probe: 'bash', launch: () => ({ file: 'bash', args: ['-il'] }) },
  { id: 'zsh', name: 'Zsh', icon: '%_', probe: 'zsh', launch: () => ({ file: 'zsh', args: ['-il'] }) },
  { id: 'fish', name: 'Fish', icon: '><>', probe: 'fish', launch: () => ({ file: 'fish', args: ['-il'] }) },
  { id: 'pwsh', name: 'PowerShell (pwsh)', icon: '>_', probe: 'pwsh', launch: () => ({ file: 'pwsh', args: ['-NoLogo'] }) },
  ...AGENT_DEFS,
];

// PowerShell 7 (pwsh.exe) is not part of Windows. Where it is missing, Windows PowerShell
// (powershell.exe, always there) runs the pwsh tabs and the AI CLIs instead.
const winOnPath = (cmd, { env = process.env, exists = fs.existsSync } = {}) =>
  String(env.PATH || env.Path || '').split(';').filter(Boolean).some(d => exists(d.replace(/[\\/]+$/, '') + '\\' + cmd));
const winPowerShell = ({ env = process.env, exists = fs.existsSync } = {}) => {
  if (winOnPath('pwsh.exe', { env, exists })) return 'pwsh.exe';
  const pf = env.ProgramFiles || 'C:\\Program Files';
  return exists(pf + '\\PowerShell\\7\\pwsh.exe') ? pf + '\\PowerShell\\7\\pwsh.exe' : 'powershell.exe';
};

function resolveShell(id, { platform = process.platform, exists = fs.existsSync, resume = '', yolo = false, mcp = '', via = '', env = process.env, bot = null } = {}) {
  if (platform !== 'win32') {
    // A shell that is not installed (e.g. pwsh asked for by a tab from Windows) falls back to the login shell.
    // AI CLIs are not checked: the shell then says "command not found", which is the useful message.
    let def = UNIX_SHELL_DEFS.find(d => d.id === id) || UNIX_SHELL_DEFS[0];
    if (!def.launchUnix && def.probe && !onPath(def.probe, { env, exists })) def = UNIX_SHELL_DEFS[0];
    const ctx = { exists, env, resume, yolo, mcp, bot, sh: loginShell({ env, exists }) };
    return def.launchUnix ? def.launchUnix(ctx) : def.launch(ctx);
  }
  const def = SHELL_DEFS.find(d => d.id === (id || 'pwsh')) || SHELL_DEFS[0];
  return def.launch({ exists, resume, yolo, mcp, via, bot, ps: winPowerShell({ env, exists }) });
}

async function listShells({ platform = process.platform, exists = fs.existsSync, has, env = process.env }) {
  const defs = platform === 'win32' ? SHELL_DEFS : UNIX_SHELL_DEFS;
  // All probes at once: each is a process of its own (where/which).
  const ok = await Promise.all(defs.map(async d => d.probe === null || !!(d.alsoOk && d.alsoOk({ exists })) || has(d.probe)));
  return defs.filter((_, i) => ok[i]).map(d => ({ id: d.id, name: typeof d.name === 'function' ? d.name({ env, exists }) : d.name, icon: d.icon }));
}

// Program status (OSC 7501) as the tab states, and its app names as Glaring's CLIs.
const PROGRAM_STATES = { idle: 'idle', working: 'working', done: 'done', blocked: 'waiting', error: 'error' };
const PROGRAM_APPS = { 'claude-code': 'claude', codex: 'codex', copilot: 'copilot', opencode: 'opencode', agy: 'agy' };

// The bundled ConPTY keeps its output open while any process is still on the console (e.g. one
// started with "start /b"), so the tab would not see its shell end. Ends it as the system's does:
// after a second without output. Also stops the reader thread, which node-pty leaves running.
function endWithShell(term) {
  const agent = term._agent;
  if (!agent?._useConptyDll) return;
  const exited = agent._$onProcessExit;
  agent._$onProcessExit = code => {
    exited.call(agent, code);
    let timer;
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        agent._outSocket.off('data', wait);
        agent._inSocket.destroy();
        agent._outSocket.destroy();
        agent._conoutSocketWorker.dispose();
      }, 1000);
    };
    agent._outSocket.on('data', wait);
    wait();
  };
}

function createPtySessions({ spawn, exists = fs.existsSync, homedir = os.homedir, platform = process.platform, env = process.env, hookEnv = () => ({}), startMode = () => '', mcpConfig = () => '', createMirror = null, botLaunch = () => null }) {
  const sessions = new Map();
  // Windows still attached to a process that ended, per tab: told when the tab gets a new one.
  const ended = new Map();
  // Ids of question sets; a restart of the server must not reuse one a window still shows.
  let asked = Date.now();

  function resizeIfValid(sess, cols, rows) {
    if (cols > 25 && rows > 5 && (cols !== sess.cols || rows !== sess.rows)) {
      sess.cols = cols; sess.rows = rows;
      try { sess.term.resize(cols, rows); } catch {}
      sess.mirror?.resize(cols, rows);
      return true;
    }
    return false;
  }

  // The replay holds only the end of the output, and a full-screen program (e.g. Claude Code) redraws
  // just what changed: the rest would stay blank. A new size makes it draw everything again, so the pty
  // is one row shorter for a moment. The delay lets the program see both sizes.
  function repaint(sess) {
    const size = rows => { try { sess.term.resize(sess.cols, rows); } catch {} };
    clearTimeout(sess.repaint);
    size(sess.rows - 1);
    sess.repaint = setTimeout(() => size(sess.rows), 100);
  }

  // Ends a pty. On Windows node-pty asks a helper process for the console's processes and closes the
  // console right away, so the helper failed ("AttachConsole failed") and they were not ended. So: list
  // them first, close after. A helper that does not answer does not hold the close up for long.
  function close(term) {
    const agent = term._agent;
    if (!agent?._useConpty || agent._useConptyDll || !agent.innerPid) return term.kill();
    const list = agent._getConsoleProcessList();
    agent._getConsoleProcessList = () => list; // what node-pty's own kill() then gets
    let timer;
    Promise.race([list, new Promise(r => (timer = setTimeout(r, 1000)))]).then(() => {
      clearTimeout(timer);
      try { term.kill(); } catch {}
    });
  }

  // Output a window has not received yet piles up in the server: over a slow connection a flood would
  // be shown for long after it ended, Ctrl+C included. So the pty is not read while even the fastest
  // window is that far behind; the program in it waits. A slower second window does not hold it up.
  const behind = (sess, limit) => sess.listeners.size > 0 && [...sess.listeners].every(l => (l.pending?.() ?? 0) > limit);
  function throttle(sess) {
    if (sess.paused || !behind(sess, FLOW_HIGH)) return;
    sess.term.pause?.();
    sess.paused = setInterval(() => {
      if (behind(sess, FLOW_LOW)) return;
      unpause(sess);
    }, 30);
  }
  function unpause(sess) {
    if (!sess.paused) return;
    clearInterval(sess.paused);
    sess.paused = null;
    try { sess.term.resume?.(); } catch {}
  }

  function kill(id) {
    ended.delete(id);
    const s = id && sessions.get(id);
    if (s) { settle(s, { status: 'closed' }); sessions.delete(id); unpause(s); try { close(s.term); } catch {} }
  }

  // A session (one pty) can have several windows attached at once, e.g. the desktop app and a
  // browser on the same server: output and exit go to all of them. The pty has one size: the
  // window that sets a new size wins, and the others are told so their terminals match.
  function attach({ id = '', cwd, shell, cols, rows, restart, resume = '', yolo = false, bg = false, task = '' }, listener) {
    // The other windows of a restarted tab: not told that it ended, but that it runs anew.
    let others = ended.get(id);
    if (restart && id) {
      const old = sessions.get(id);
      if (old) { others = old.listeners; old.listeners = new Set(); }
      kill(id);
    }
    let sess = id && sessions.get(id);
    if (!sess) {
      const dir = cwd && exists(cwd) ? cwd : homedir();
      // A bot's tab whose run is not known must not start its CLI: it would have other rights.
      const bot = task ? botLaunch(task, shell) : null;
      const { file, args } = resolveShell(task && !bot ? '' : shell, { platform, exists, resume, yolo, env, bot, via: startMode(), mcp: id ? mcpConfig() : '' });
      const ptyEnv = { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor', ...(id ? hookEnv(id) : {}) };
      delete ptyEnv.NO_COLOR;
      const launch = withCwdReport(file, args, ptyEnv, platform);
      const options = { name: 'xterm-256color', cols, rows, cwd: dir, env: ptyEnv };
      // Windows: the ConPTY that comes with node-pty passes a program's requests on to the terminal
      // and the answers back (program status, OSC 7501); the system's does not. If it cannot start,
      // the system's runs the tab.
      const start = f => {
        if (platform === 'win32') {
          try {
            const term = spawn(f, launch.args, { ...options, useConptyDll: true });
            endWithShell(term);
            return term;
          } catch {}
        }
        return spawn(f, launch.args, options);
      };
      let term;
      try {
        try { term = start(file); } catch (e) {
          // pwsh.exe can be installed and still not be found, e.g. when it is not on the PATH this
          // process got (installed after login, Store alias). Windows PowerShell takes the same args.
          if (platform !== 'win32' || !/pwsh(\.exe)?$/i.test(file)) throw e;
          term = start('powershell.exe');
        }
      } catch (e) {
        // The program could not be started (e.g. not installed): say so in the tab instead of
        // letting the error take down the server (and with it the desktop app).
        listener.init({ cols, rows, fresh: true });
        listener.data(`\r\n\x1b[31mCould not start ${file}: ${String(e && e.message || e).trim()}\x1b[0m\r\n`);
        listener.exit(-1);
        return { write() {}, resize() {}, answer() {}, detach() {} };
      }
      sess = { term, buf: '', listeners: new Set([listener]), cols, rows, dir, task, records: createRecords(), since: Date.now() };
      const reader = createStatusReader();
      if (id) sessions.set(id, sess);
      listener.init({ cols, rows, fresh: true });
      if (task && !bot) listener.data('\r\n\x1b[31mGlaring: the run of this bot is gone. Start the bot again.\x1b[0m\r\n');
      if (others) {
        ended.delete(id);
        for (const l of others) if (l !== listener) l.restarted?.();
      }
      const report = {};
      term.onData(data => {
        const at = reportedCwd(report, data, platform);
        if (at) follow(id, { cwd: at });
        const { out, events } = reader.feed(data);
        // In order: the support answer has to reach the program before the one to DA1.
        for (const e of events) program(sess, e);
        if (!out) return;
        if (platform === 'win32' && !sess.listeners.size) {
          const replies = unattendedReplies(out);
          if (replies) term.write(replies);
        }
        sess.buf += out;
        sess.mirror?.write(out);
        if (sess.buf.length > SCROLLBACK_MAX) sess.buf = sess.buf.slice(-SCROLLBACK_KEEP);
        send(sess, out);
        throttle(sess);
      });
      term.onExit(({ exitCode }) => {
        unpause(sess);
        if (id && sessions.get(id) === sess) {
          sessions.delete(id);
          ended.set(id, sess.listeners);
        }
        settle(sess, { status: 'closed' });
        for (const l of sess.listeners) l.exit(exitCode);
      });
    } else {
      listener.init({ cols: sess.cols, rows: sess.rows, fresh: false });
      if (sess.buf) listener.data(withoutQueries(sess.buf), true);
      sess.listeners.add(listener);
      if (sess.state && listener.state) listener.state(sess.state, true, sess.cli, sess.status);
      if (sess.moved && listener.folder) listener.folder(sess.moved);
      if (sess.ask && listener.questions) listener.questions(sess.ask.shown, true);
      if (sess.handTo && listener.next) listener.next(sess.handTo.name);
      if (sess.conversation !== undefined && listener.conversation) listener.conversation(sess.conversation, sess.conversationCli);
      // bg: a window that only watches this tab (its page is open in another window). It neither
      // sets the size nor makes the program draw again: it connects anew once it shows the tab.
      if (!bg) {
        if (resizeIfValid(sess, cols, rows)) announceSize(sess, null);
        else repaint(sess);
      }
    }
    const s = sess;
    listener.watching = bg;
    return {
      write: data => s.term.write(data),
      resize: (c, r) => { if (resizeIfValid(s, c, r)) announceSize(s, listener); },
      // The user's answers to the questions askId; null: dismissed.
      answer(askId, answers) {
        if (s.ask?.shown.id !== askId) return;
        settle(s, Array.isArray(answers) ? { answers } : { status: 'dismissed' });
      },
      detach() {
        s.listeners.delete(listener);
        if (!s.listeners.size && ended.get(id) === s.listeners) ended.delete(id);
        if (!id) { try { close(s.term); } catch {} }
      },
    };
  }

  // Output to the windows. Requests a terminal answers go to one of them only, one that shows the
  // tab: otherwise the program would get an answer per window.
  function send(s, data) {
    const all = [...s.listeners], first = all.find(l => !l.watching) || all[0];
    for (const l of all) l.data(l === first ? data : withoutQueries(data));
  }

  // What the pty's output says by itself (program-status.js).
  function program(s, e) {
    if (e.type === 'query') return s.term.write(SUPPORTED);
    if (e.type === 'da1') return s.term.write(DA1_REPLY);
    if (e.type === 'prompt') { s.records.dropRunning(); s.reporting = false; }
    else { s.records.apply(e.report); s.reporting = !!s.records.current(); }
    publish(s);
  }

  // Tells the windows the state the program reports, when it changed.
  function publish(s) {
    const r = s.records.current();
    if (!r) {
      if (!s.status) return;
      s.status = undefined;
      s.state = s.cli = '';
      s.since = Date.now();
      for (const l of s.listeners) if (l.state) l.state('end', false, '');
      return;
    }
    const state = PROGRAM_STATES[r.state], cli = PROGRAM_APPS[r.app] || '';
    const status = { msg: (r.msg || r.title).slice(0, 300), kind: r.kind };
    if (s.status && state === s.state && status.msg === s.status.msg && status.kind === s.status.kind) return;
    if (state !== s.state) s.since = Date.now();
    s.state = state;
    s.cli = cli || s.cli || '';
    s.status = status;
    for (const l of s.listeners) if (l.state) l.state(state, false, s.cli, status);
  }

  // State an AI CLI reported through its hooks. false: not taken (no such session, or the CLI
  // reports its state itself). While it does, only the end of its session counts, and not while it
  // is busy (that is then another one, e.g. started as its tool).
  function setState(id, state, cli = '') {
    const s = id && sessions.get(id);
    if (!s || nested(s, cli)) return false;
    if (s.reporting && (state !== 'end' || s.state === 'working' || s.state === 'waiting')) {
      // A program that does not name itself is named by its hooks.
      if (cli && !s.cli) {
        s.cli = cli;
        for (const l of s.listeners) if (l.state) l.state(s.state, false, cli, s.status);
      }
      return false;
    }
    // What it reported earlier is out of date now.
    s.records.clear();
    s.reporting = false;
    s.status = undefined;
    s.cli = state === 'end' ? '' : cli;
    const next = state === 'end' ? '' : state;
    if (next !== s.state) s.since = Date.now();
    s.state = next;
    for (const l of s.listeners) if (l.state) l.state(state, false, cli);
    return true;
  }

  // A CLI started by the one that is busy here (e.g. as its tool) inherits the tab: not its events.
  const nested = (s, cli) => !!cli && !!s.cli && cli !== s.cli && (s.state === 'working' || s.state === 'waiting');

  // The folder the AI CLI works in, from a hook event: told to the windows when it changes.
  function follow(id, body, cli = '') {
    const s = id && sessions.get(id);
    if (!s || nested(s, cli)) return;
    s.seen ||= startFolder(s.dir);
    const moved = folderOf(body, s.seen);
    if (!moved) return;
    s.moved = moved;
    for (const l of s.listeners) if (l.folder) l.folder(moved);
  }

  // Questions of the AI CLI (mcp.js), shown by the windows until answered. One set per tab.
  // null: no such session.
  function ask(id, questions) {
    const s = id && sessions.get(id);
    if (!s) return null;
    settle(s, { status: 'replaced' });
    let resolve;
    const done = new Promise(r => { resolve = r; });
    const own = s.ask = { shown: { id: ++asked, questions }, resolve };
    s.since = Date.now();
    for (const l of s.listeners) if (l.questions) l.questions(own.shown, false);
    return { done, cancel: () => { if (s.ask === own) settle(s, { status: 'closed' }); } };
  }

  // Tells the windows of a tab that its AI CLI saved a page (doc: its id), to show it at once.
  function show(id, doc) {
    const s = id && sessions.get(id);
    if (!s) return false;
    for (const l of s.listeners) if (l.page) l.page(doc);
    return true;
  }

  function settle(s, result) {
    const open = s.ask;
    if (!open) return;
    s.ask = null;
    s.since = Date.now();
    for (const l of s.listeners) if (l.questions) l.questions(null, false, result.status || 'answered');
    open.resolve(result);
  }

  // The AI CLI's conversation, from a hook event ('' = none to resume): the windows save it with the tab.
  function converse(id, conversation, cli) {
    const s = id && sessions.get(id);
    if (!s || nested(s, cli)) return false;
    s.conversation = conversation;
    s.conversationCli = cli;
    for (const l of s.listeners) if (l.conversation) l.conversation(conversation, cli);
    return true;
  }

  // Tells the attached windows the pty's size, except the one that set it.
  function announceSize(sess, except) {
    for (const l of sess.listeners) if (l !== except && l.resize) l.resize({ cols: sess.cols, rows: sess.rows });
  }

  // The bot that is to take over from this tab (handover.js), '' = none: shown by the windows.
  function next(id, name) {
    const s = id && sessions.get(id);
    if (!s) return;
    s.handTo = name ? { name, reminded: false } : null;
    for (const l of s.listeners) if (l.next) l.next(name);
  }
  // Its name the first time the CLI stops with a handover still open, else ''.
  function remind(id) {
    const s = id && sessions.get(id);
    if (!s?.handTo || s.handTo.reminded) return '';
    s.handTo.reminded = true;
    return s.handTo.name;
  }
  // Where the tab's AI CLI works, and the bot run it was started with.
  function info(id) {
    const s = id && sessions.get(id);
    return s ? { folder: s.moved || s.dir, task: s.task || '' } : null;
  }

  // For phone access (mobile.js), which only looks and types: it neither starts a session nor
  // attaches to it, so the size and the flow control stay the windows'.
  function peek(id) {
    const s = sessions.get(id);
    return s ? { state: s.state || '', asking: !!s.ask, since: s.since || 0, dir: s.dir } : null;
  }

  // The session's screen as a headless terminal, made on the first look and kept up to date from then
  // on. null: no such session.
  function mirror(id) {
    const s = sessions.get(id);
    if (!s || !createMirror) return null;
    if (!s.mirror) {
      s.mirror = createMirror(s.cols, s.rows);
      s.mirror.write(s.buf);
      repaint(s); // a full-screen program draws everything again, see above
    }
    return s.mirror;
  }

  function write(id, data) {
    const s = sessions.get(id);
    if (!s) return false;
    s.term.write(data);
    return true;
  }

  return { attach, kill, setState, follow, converse, ask, show, next, remind, info, peek, mirror, write, has: id => sessions.has(id) };
}

module.exports = { createPtySessions, resolveShell, listShells, findGitBash, loginShell, winPowerShell };
