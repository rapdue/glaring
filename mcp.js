// Glaring's MCP server for the AI CLIs, over HTTP. ask_user: the questions show on a page of the tab
// that asked, and the call returns once the user has answered them there. show_page: an HTML page of
// the agent's own is saved with the tab's section and shown; the call returns at once. read_page: the
// pages saved there, to change one. list_agents,
// plan_handoff, handoff: a bot takes over the task (handover.js).
const { embedImages, shortenImages, restoreImages } = require('./page-images');

const MAX_QUESTIONS = 20;
const KEEPALIVE = 25000; // a call without progress is given up after a few minutes
const MAX_PAGE = 500000; // characters of HTML

const TOOL = {
  name: 'ask_user',
  description: 'Ask the user questions on an interactive page in Glaring instead of in the terminal (or your built-in question tool). Use it whenever the user asks for questions "in Glaring" — including common typos like "Grailing", "Glareing", "Glarig", or phrases like "ask me in Glaring/Grailing", "frag mich in Glaring", "mach das in Glaring". '
    + 'Send all questions of a round in one call, each with your recommended answer. The call returns when the user has submitted the answers, which can take long: wait for it, do not ask again in the terminal.',
  inputSchema: {
    type: 'object',
    properties: {
      questions: {
        type: 'array', minItems: 1, maxItems: MAX_QUESTIONS,
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'The question, one line' },
            body: { type: 'string', description: 'Context and choices' },
            recommendation: { type: 'string', description: 'The answer you recommend' },
          },
          required: ['title'],
        },
      },
    },
    required: ['questions'],
  },
};

const PAGE_TOOL = {
  name: 'show_page',
  description: 'Show the user an HTML page in Glaring, next to this terminal: a report, table, chart, diagram or comparison. Use it whenever the user asks to see something "in Glaring" (including typos like "Grailing", "Glareing", "Glarig") that is not a question. '
    + 'The page must be one self-contained document with inline CSS and JavaScript: it has no network access, and only data: images and fonts load. '
    + 'It follows the theme of Glaring: background and text colour are already set, so do not set your own; for cards, lines and accents use var(--card), var(--border), var(--muted-foreground), var(--primary) and var(--primary-foreground). '
    + 'To show a picture file of this machine (e.g. a screenshot), write <img src="ABSOLUTE PATH">: Glaring puts it into the page (PNG, JPEG, GIF, WebP, up to 5 MB each and 50 MB together). '
    + 'A button may offer a follow-up with parent.postMessage({glaring: "reply", text: "..."}, "*"): the text is put into the user\'s input line, and the user decides whether to send it. '
    + 'The page is kept with the project until the user deletes it. A page with the same title replaces the earlier one; use a new title for a new page. To change a page you do not have any more, get it with read_page first. The call returns at once.',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Short title of the page' },
      html: { type: 'string', description: 'The whole HTML document' },
      prompt: { type: 'string', description: 'What to do to build this page again with current data, as a task for an agent that knows nothing of this conversation: what was asked, the data sources and how to query them, filters and layout. The user can run it from the page, also at set times. Give it whenever the data can change.' },
    },
    required: ['title', 'html'],
  },
};

const READ_TOOL = {
  name: 'read_page',
  description: 'Read an HTML page saved in Glaring for this project (shown with show_page, also by an earlier session): without a title the list of the pages, with a title its HTML. '
    + 'To change a page, read it, edit the HTML and show it with the same title. Pictures read as "glaring-image:…": leave these as they are and show_page puts the pictures back.',
  inputSchema: {
    type: 'object',
    properties: { title: { type: 'string', description: 'Title of the page, as the list gives it' } },
  },
};

/** What read_page answers. Throws when there is no such page. */
function readPage(saved, title) {
  const wanted = typeof title === 'string' ? title.trim() : '';
  if (!wanted) return saved.length ? saved.map(p => p.title).join('\n') : 'No pages are saved for this project.';
  const page = saved.find(p => p.title === wanted);
  if (!page) throw new Error(`No page "${wanted}". ` + (saved.length ? 'Saved pages:\n' + saved.map(p => p.title).join('\n') : 'No pages are saved for this project.'));
  return shortenImages(page.html());
}

/** The page of a call, or null when there is nothing to show or it is too large. */
function cleanPage(args) {
  const title = typeof args?.title === 'string' ? args.title.trim().slice(0, 200) : '';
  const html = typeof args?.html === 'string' ? args.html : '';
  return title && html.trim() && html.length <= MAX_PAGE ? { title, html, prompt: typeof args?.prompt === 'string' ? args.prompt : '' } : null;
}

const agentProp = { type: 'string', description: 'Name of the bot, as list_agents gives it' };
const HANDOVER_TOOLS = [
  {
    name: 'list_agents',
    description: 'The bots the user has saved in Glaring, which can take over a task.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'plan_handoff',
    description: 'Call at the start of a task when the user says that a Glaring bot or agent is to take over once you are done (e.g. "then hand over to Reviewer", "danach Reviewer"). Shows it on the tab.',
    inputSchema: { type: 'object', properties: { to: agentProp }, required: ['to'] },
  },
  {
    name: 'handoff',
    description: 'Starts a Glaring bot in a new tab to take over. Only when the user asked for it, and once your work is finished. The bot knows nothing of this conversation.',
    inputSchema: {
      type: 'object',
      properties: {
        to: agentProp,
        summary: { type: 'string', description: 'What was asked, what you did, and what the bot is to look at' },
        folder: { type: 'string', description: 'The folder you worked in, if it is not the one this session started in (e.g. a worktree)' },
      },
      required: ['to', 'summary'],
    },
  },
];

const text = v => (typeof v === 'string' ? v.trim().slice(0, 20000) : '');

/** The questions of a call as they are shown, or null when there is nothing to ask. */
function cleanQuestions(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_QUESTIONS) return null;
  const out = list.map(q => ({ title: text(q?.title), body: text(q?.body), recommendation: text(q?.recommendation) }));
  return out.every(q => q.title) ? out : null;
}

/** What the agent reads. result: {answers} or {status: 'dismissed' | 'replaced' | 'closed'}. */
function resultText(questions, result) {
  if (result.status === 'dismissed') return 'The user dismissed the questions without answering. Ask what they want instead.';
  if (result.status) return 'The questions were not answered: ' + (result.status === 'replaced' ? 'newer questions replaced them.' : 'the session was closed.');
  return 'The user answered in Glaring:\n\n' + questions.map((q, i) => `${i + 1}. ${q.title}\nAnswer: ${text(result.answers[i]) || '(left open)'}`).join('\n\n');
}

/**
 * ask(tab, questions): {done: Promise<result>, cancel()}, or null when the tab does not exist.
 * show(tab, {title, html}): saves and shows it; false when the tab does not exist.
 * pages(tab): the saved pages of the tab's folder as [{title, html()}], or null without a tab.
 */
function createMcp({ ask, show, pages, handover = null, version = '' }) {
  const running = new Map(); // tab + request id -> cancel

  return async function mcp(req, res) {
    const reply = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(body ? JSON.stringify(body) : ''); };
    // No stream of its own for messages of the server: there are none.
    if (req.method !== 'POST') return reply(405);
    let body = '';
    req.setEncoding('utf8');
    for await (const ch of req) if (body.length < 4e6) body += ch; // a page, escaped as JSON
    let msg;
    try { msg = JSON.parse(body); } catch { return reply(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    const tab = String(req.headers['x-glaring-tab'] || '');
    const { id, method, params = {} } = msg || {};
    if (id === undefined) {
      if (method === 'notifications/cancelled') running.get(tab + ' ' + params.requestId)?.();
      return reply(202);
    }
    const result = r => reply(200, { jsonrpc: '2.0', id, result: r });
    const error = (code, message) => reply(200, { jsonrpc: '2.0', id, error: { code, message } });

    if (method === 'initialize') return result({ protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'glaring', version } });
    if (method === 'ping') return result({});
    if (method === 'tools/list') return result({ tools: [TOOL, PAGE_TOOL, READ_TOOL, ...(handover ? HANDOVER_TOOLS : [])] });
    if (method !== 'tools/call') return error(-32601, 'Method not found');
    const fail = message => result({ content: [{ type: 'text', text: message }], isError: true });
    if (params.name === PAGE_TOOL.name) {
      const page = cleanPage(params.arguments);
      if (!page) return fail(`title and html are needed, html of at most ${MAX_PAGE} characters.`);
      try {
        page.html = embedImages(page.html);
        if (page.html.includes('glaring-image:')) page.html = restoreImages(page.html, (pages(tab) || []).map(p => p.html()));
      } catch (e) { return fail(e.message); }
      if (!show(tab, page)) return fail('This session has no Glaring tab: answer in the terminal.');
      return result({ content: [{ type: 'text', text: 'The page is shown in Glaring.' }] });
    }
    if (params.name === READ_TOOL.name) {
      const saved = pages(tab);
      if (!saved) return fail('This session has no Glaring tab.');
      try { return result({ content: [{ type: 'text', text: readPage(saved, params.arguments?.title) }] }); }
      catch (e) { return fail(e.message); }
    }
    if (handover && HANDOVER_TOOLS.some(t => t.name === params.name)) {
      const a = params.arguments || {};
      try {
        const out = params.name === 'list_agents' ? handover.list() : params.name === 'plan_handoff' ? handover.plan(tab, a.to) : await handover.handoff(tab, a);
        return result({ content: [{ type: 'text', text: out }] });
      } catch (e) { return fail(e.message); }
    }
    if (params.name !== TOOL.name) return error(-32602, 'Unknown tool');

    const questions = cleanQuestions(params.arguments?.questions);
    if (!questions) return fail(`questions: 1 to ${MAX_QUESTIONS} entries, each with a title.`);
    const call = ask(tab, questions);
    if (!call) return fail('This session has no Glaring tab: ask in the terminal.');

    // The answer can take hours: a stream that starts at once and reports progress meanwhile.
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.flushHeaders();
    const event = m => res.write(`event: message\ndata: ${JSON.stringify(m)}\n\n`);
    const progressToken = params._meta?.progressToken;
    let n = 0;
    const timer = setInterval(() => {
      if (progressToken === undefined) res.write(': waiting\n\n');
      else event({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken, progress: ++n, message: 'Waiting for the user' } });
    }, KEEPALIVE);
    const key = tab + ' ' + id;
    let cancelled = false;
    const cancel = () => { cancelled = true; call.cancel(); };
    running.set(key, cancel);
    res.on('close', () => { if (!res.writableEnded) cancel(); });
    const answer = await call.done;
    clearInterval(timer);
    running.delete(key);
    // A cancelled call gets no response.
    if (!cancelled) event({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: resultText(questions, answer) }] } });
    res.end();
  };
}

/** The --mcp-config file of the CLI: address, token and tab come from the terminal's environment. */
const mcpConfig = () => ({
  mcpServers: {
    glaring: {
      type: 'http',
      url: '${GLARING_MCP_URL}',
      headers: { 'x-glaring-token': '${GLARING_HOOK_TOKEN}', 'x-glaring-tab': '${GLARING_TAB}' },
      timeout: 86400000,
    },
  },
});

/**
 * The --additional-mcp-config file of Copilot: it takes variables in the headers, not in the address.
 */
const copilotConfig = url => ({
  mcpServers: {
    glaring: { ...mcpConfig().mcpServers.glaring, url, tools: ['*'] },
  },
});

/** The file of OpenCode 2 (OPENCODE_CONFIG). */
const opencodeConfig = () => ({
  mcp: {
    servers: {
      glaring: {
        type: 'remote',
        url: '{env:GLARING_MCP_URL}',
        oauth: false,
        headers: { 'x-glaring-token': '{env:GLARING_HOOK_TOKEN}', 'x-glaring-tab': '{env:GLARING_TAB}' },
      },
    },
  },
});

module.exports = { createMcp, mcpConfig, copilotConfig, opencodeConfig, cleanQuestions, cleanPage, resultText };
