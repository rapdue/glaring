// The AI coding CLIs Glaring knows: how each looks in the sidebar and how it is recognized in a
// terminal (its output, or the window title it sets).

export const ICONS = {
	claude: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 12V2.5M12 12l5-7.6M12 12l8.8-4.4M12 12h9.5M12 12l7.6 5.6M12 12l3.6 8.8M12 12l-1.6 9.6M12 12l-6.4 7M12 12l-9.6 2M12 12L3 8.4M12 12L6 4.8"/></svg>',
	agy: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2Z"/></svg>',
	copilot: '<svg viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M7.5 3C10 3 11.3 4 12 5c.7-1 2-2 4.5-2 3 0 4 2.200 3.8 5.5 1.200.8 1.7 1.800 1.7 3v4c-2.400 3.2-6 5-10 5s-7.600-1.800-10-5v-4c0-1.200.5-2.200 1.7-3C3.500 5.2 4.500 3 7.500 3ZM7.600 5C6 5 5.500 6 5.600 8c.1 1.500.8 2 2.200 2 1.900 0 3-1 3-3 0-1.400-1-2-3.200-2Zm8.800 0c-2.200 0-3.200.6-3.200 2 0 2 1.100 3 3 3 1.400 0 2.100-.5 2.200-2 .1-2-.4-3-2-3ZM5 12.500v3.700C7 18 9.400 19 12 19s5-1 7-2.800v-3.700c-2.500.900-5 .500-7-1.300-2 1.800-4.500 2.200-7 1.300Zm3.500 1.700c.6 0 1 .400 1 1v1.600c0 .6-.4 1-1 1s-1-.4-1-1v-1.6c0-.6.4-1 1-1Zm7 0c.6 0 1 .400 1 1v1.600c0 .6-.4 1-1 1s-1-.4-1-1v-1.6c0-.6.4-1 1-1Z"/></svg>',
	codex: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9L12 3z"/><path d="M12 8v8M8.5 10l7 4M15.5 10l-7 4"/></svg>',
	opencode: '<svg viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M5 4h14v16H5zM9 8v8h6V8z"/></svg>'
} as const;

export type AgentId = keyof typeof ICONS;

export type Agent = { short: string; full: string; color: string; icon: string; out: RegExp; title: RegExp };

export const AGENTS: Record<AgentId, Agent> = {
	claude: { short: 'Claude', full: 'Claude Code', color: '#d97757', icon: ICONS.claude, out: /Claude Code v\d|Claude (Pro|Max)|\x1b\]0;[^\x07\x1b]*Claude Code/i, title: /claude/i },
	agy: { short: 'agy', full: 'Antigravity (agy)', color: '#1a73e8', icon: ICONS.agy, out: /Antigravity|Gemini (Neon|Carbon|Helium|Hydrogen)|\bagy\s+v\d|\x1b\]0;[^\x07\x1b]*(antigravity|\bagy\b)/i, title: /antigravity|\bagy\b/i },
	copilot: { short: 'Copilot', full: 'GitHub Copilot CLI', color: '#6e40c9', icon: ICONS.copilot, out: /GitHub Copilot|copilot-cli|\bcopilot\s+v?\d|\x1b\]0;[^\x07\x1b]*copilot/i, title: /copilot/i },
	codex: { short: 'Codex', full: 'OpenAI Codex CLI', color: '#10a37f', icon: ICONS.codex, out: /OpenAI Codex|\bcodex\s+v?\d|\x1b\]0;[^\x07\x1b]*codex/i, title: /\bcodex\b/i },
	opencode: { short: 'OpenCode', full: 'OpenCode', color: '#db2777', icon: ICONS.opencode, out: /\bopencode\s+v?\d|\x1b\]0;[^\x07\x1b]*opencode/i, title: /opencode/i }
};

export const AGENT_IDS = Object.keys(AGENTS) as AgentId[];
/** CLIs that can report their state through hooks (see agent-hooks.js). */
export const HOOK_CLIS: readonly string[] = ['claude', 'agy', 'copilot', 'codex'];
/** claude last: its title pattern is the broadest. */
export const DETECT_ORDER: AgentId[] = ['agy', 'copilot', 'codex', 'opencode', 'claude'];
export const isAgent = (k: string | null | undefined): k is AgentId => !!k && Object.hasOwn(AGENTS, k);

export const SHELL_COLOR = '#888';
/** Colour of a kind of tab (an AI CLI, or "shell"). */
export const kindColor = (k: string) => (isAgent(k) ? AGENTS[k].color : SHELL_COLOR);

/** Detects an AI CLI in a chunk of terminal output. */
export const detectInOutput = (data: string) => DETECT_ORDER.find((k) => AGENTS[k].out.test(data)) || '';
/** Detects an AI CLI in a window title. */
export const detectInTitle = (title: string) => DETECT_ORDER.find((k) => AGENTS[k].title.test(title)) || '';
/** A shell prompt as window title: the AI CLI has ended. */
export const isShellTitle = (title: string) => /^(Windows PowerShell|pwsh(\.exe)?|cmd(\.exe)?|PS\s+[A-Z]:|PS\s+\/|-?(ba|z|fi)?sh$|[\w.-]+@[\w.-]+:)/i.test(title.trim());
/** First word of a typed command line, as AI CLI id when it is one. */
export const agentOfCommand = (line: string) => {
	const w = line.trim().split(/\s+/)[0]?.toLowerCase().replace(/\.(exe|cmd|ps1)$/, '');
	return isAgent(w) ? w : '';
};
