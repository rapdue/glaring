// The subagents of the AI CLIs in the tabs, read only: which ones a tab has (listed under it in the
// sidebar) and which one's activity is shown in place of the terminal. The server reads them from
// the CLI's own logs (subagents.js there).
import { post } from '#lib/api.js';

export type Subagent = {
	id: string;
	parentId: string | null;
	type: string;
	description: string;
	status: 'running' | 'done' | 'failed' | 'stopped';
	startedAt: number;
	endedAt: number;
};
export type SubagentEntry = { seq: number; kind: 'prompt' | 'text' | 'tool' | 'result'; text: string; at: number; name?: string; error?: boolean; encrypted?: boolean };
export type SubagentLog = { agent?: Subagent; entries?: SubagentEntry[]; truncated?: boolean; answer?: number | null; gone?: boolean };

/** The CLIs whose subagents the server can read. */
const KINDS = ['claude', 'codex', 'copilot', 'agy'];
/** Finished subagents shown without asking for more. */
const RECENT = 3;
const CLEARED = 'consoleSubCleared';

function stored(): Record<string, string[]> {
	try {
		return JSON.parse(localStorage.getItem(CLEARED) || '{}');
	} catch {
		return {};
	}
}

class Subagents {
	lists = $state.raw<Record<string, Subagent[]>>({});
	/** The subagent shown in place of its tab's terminal. */
	open = $state.raw<{ tab: string; kind: string; agent: string } | null>(null);
	/** Time of the last poll, for the durations of running ones. */
	now = $state(Date.now());
	#cleared = $state.raw<Record<string, string[]>>(stored());
	#expanded = $state.raw<string[]>([]);
	#busy = false;

	/** Follows the lists of the given tabs; returns how to stop. */
	start(tabs: () => { id: string; kind: string }[]) {
		const poll = async () => {
			if (this.#busy || document.hidden) return;
			const ask = tabs().filter((t) => KINDS.includes(t.kind)).map(({ id, kind }) => ({ id, kind }));
			this.now = Date.now();
			if (!ask.length) return void (this.lists = {});
			this.#busy = true;
			try {
				const next = await post<Record<string, Subagent[]>>('subagents', { tabs: ask });
				if (JSON.stringify(next) !== JSON.stringify(this.lists)) this.lists = next;
			} catch {
				/* keep the last */
			} finally {
				this.#busy = false;
			}
		};
		const id = setInterval(poll, 2500);
		poll();
		return () => clearInterval(id);
	}

	show(tab: string, kind: string, agent: string) {
		this.open = { tab, kind, agent };
	}
	close() {
		this.open = null;
	}

	/** What the sidebar lists for a tab: running ones and the latest finished, the others on request. */
	view(tab: string) {
		const cleared = new Set(this.#cleared[tab] || []);
		const all = (this.lists[tab] || []).filter((a) => a.status === 'running' || !cleared.has(a.id));
		const finished = all.filter((a) => a.status !== 'running');
		const expanded = this.#expanded.includes(tab);
		const hidden = new Set(expanded ? [] : finished.slice(0, -RECENT).map((a) => a.id));
		return { rows: tree(all).filter((r) => !hidden.has(r.agent.id)), finished: finished.length, more: Math.max(0, finished.length - RECENT), expanded };
	}
	toggle(tab: string) {
		this.#expanded = this.#expanded.includes(tab) ? this.#expanded.filter((t) => t !== tab) : [...this.#expanded, tab];
	}
	/** Takes the finished ones of a tab off the list (in this browser). */
	clear(tab: string) {
		const gone = (this.lists[tab] || []).filter((a) => a.status !== 'running').map((a) => a.id);
		const next = { ...this.#cleared, [tab]: [...new Set([...(this.#cleared[tab] || []), ...gone])].slice(-200) };
		// Only for tabs that still list something.
		for (const id of Object.keys(next)) if (id !== tab && !this.lists[id]) delete next[id];
		this.#cleared = next;
		localStorage.setItem(CLEARED, JSON.stringify(next));
	}
}

/** Each subagent followed by those it started, with its depth. */
export function tree(list: Subagent[]) {
	const ids = new Set(list.map((a) => a.id));
	const rows: { agent: Subagent; depth: number }[] = [];
	const seen = new Set<string>();
	const walk = (agent: Subagent, depth: number) => {
		if (seen.has(agent.id)) return;
		seen.add(agent.id);
		rows.push({ agent, depth });
		for (const child of list) if (child.parentId === agent.id) walk(child, depth + 1);
	};
	for (const a of list) if (!a.parentId || !ids.has(a.parentId)) walk(a, 0);
	for (const a of list) walk(a, 0);
	return rows;
}

export const subagents = new Subagents();
