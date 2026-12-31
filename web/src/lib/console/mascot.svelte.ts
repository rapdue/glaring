// State & hidden-CLI quip engine for the Glaring cat mascot.
import { get, post } from '#lib/api.js';
import { lang, type Lang } from '#lib/i18n.svelte.js';
import { settings } from '#lib/settings.svelte.js';
import { ALL, con } from './store.svelte.js';

export type MascotMode = 'logo' | 'pagebar' | 'roam';
export type MascotQuipMode = 'off' | 'local' | 'cli';
export type MascotTone = 'cheeky' | 'sarcastic' | 'motivating';
export type MascotCodeContext = 'off' | 'keywords' | 'full';
export type MascotRule = { mode: 'local' | 'nocode' | 'cli'; cli?: string; model?: string };
export type MascotEvent = 'done' | 'needs' | 'idle' | 'poke' | 'test';

export const DEFAULT_KEYWORDS = 'TODO, FIXME, HACK, temp fix, workaround, quickfix, XXX';

export type MascotTarget = {
	pageId: string;
	pageName: string;
	kind: 'needs' | 'done';
	count: number;
	tabId: string;
	tabTitle: string;
	tabCli: string;
	dir: string;
	signature: string;
};

export type MascotInfo = {
	installed: string[];
	presets: Record<string, string[]>;
};

export type LocalScanFacts = {
	repo: string;
	branch: string;
	dirtyCount: number;
	dirtyFiles: string[];
	counts: Record<string, number>;
	todos: { file: string; line: number; tag: string; task: string }[];
};

const SCANS_KEY = 'glaringMascotScans';
const SCAN_TTL_MS = 10 * 60 * 1000; // 10 minutes per section before re-scanning

const LOCAL_QUIPS = {
	de: {
		done: [
			(p: string) => `Machst du auch noch was selbst? „${p}“ ist jedenfalls fertig.`,
			(p: string) => `Fauler Sack – auf „${p}“ ist ein Job fertig. Beweg mal die Maus!`,
			(p: string) => `„${p}“ ist durch. Aber klar, schau ruhig weiter Löcher in die Luft.`,
			(p: string) => `Lässt du wieder nur die Bots schuften? „${p}“ wartet auf dich!`,
			(p: string) => `Fertiger Job auf „${p}“! Klick drauf, bevor ich drüberlaufe.`
		],
		needs: [
			(p: string) => `Hey Faulpelz, „${p}“ braucht deine Antwort! Soll ich sonst Enter drücken?`,
			(p: string) => `Machst du heute noch was? „${p}“ wartet auf dich!`,
			(p: string) => `Auf „${p}“ hängt was an dir. Ein Klick tut nicht weh.`
		],
		poke: [
			() => 'Machst du auch noch was selbst oder stupst du nur Katzen an?',
			() => 'Fass mich nicht an, fauler Sack, geh lieber deine Tabs checken.',
			() => 'Noch ein Klick und ich setz mich auf deine Enter-Taste.',
			() => 'Miau. Die Bots arbeiten, du klickst auf mich. Starke Leistung.',
			() => 'Stör mich nicht beim Putzen, deine Branches warten.'
		],
		idle: [
			() => 'Machst du auch noch was selbst oder schaust du nur den Bots zu?',
			() => 'Fauler Hund… ich putz mir derweil mal den Popo.',
			() => 'Deine Maus bewegt sich kaum. Lebst du noch?',
			() => 'Alle Bots am Schuften und du trinkst Kaffee. Respekt.'
		]
	},
	en: {
		done: [
			(p: string) => `Do you even do anything yourself anymore? "${p}" is done.`,
			(p: string) => `Lazy bum — "${p}" finished a job. Move that mouse!`,
			(p: string) => `"${p}" wrapped up while you stared at the screen.`,
			(p: string) => `Making the bots do all the work again? Check "${p}"!`,
			(p: string) => `"${p}" finished! Click it before I walk across your keyboard.`
		],
		needs: [
			(p: string) => `Hey slacker, "${p}" needs your input! Want me to hit Enter?`,
			(p: string) => `You gonna do anything today? "${p}" is waiting on you.`,
			(p: string) => `Something on "${p}" actually needs a human. Shocking.`
		],
		poke: [
			() => 'Do you even code yourself or just poke cats all day?',
			() => "Don't poke me, go check your tabs.",
			() => 'One more click and I sit on your Enter key.',
			() => 'Bots are working, you are poking a cat. Peak productivity.',
			() => 'Excuse me, I was busy grooming.'
		],
		idle: [
			() => 'Do you even work anymore or just watch the bots?',
			() => 'Lazy human… guess I will just lick my butt then.',
			() => 'That cursor looks lonely. Mind if I chase it?',
			() => 'All bots working, zero humans typing. Classic.'
		]
	}
};

const CLI_COOLDOWN_MS = 60000;
const POKE_COOLDOWN_MS = 4000;

class MascotStore {
	info = $state<MascotInfo | null>(null);
	infoLoading = $state(false);
	lastCliCall = 0;
	/** Counts the resets of the basket's place, for the cat to move it. */
	bedResets = $state(0);
	resetBed() {
		localStorage.removeItem('glaringMascotBed');
		this.bedResets++;
	}
	quipBusy = $state(false);
	/** Per-section stored harmless keyword scan results (persisted in localStorage). */
	scans = $state<Record<string, { at: number; facts: LocalScanFacts }>>({});
	scanning = $state<Record<string, boolean>>({});
	#pickIdx = 0;

	constructor() {
		if (typeof localStorage !== 'undefined') {
			try {
				this.scans = JSON.parse(localStorage.getItem(SCANS_KEY) || '{}') || {};
			} catch {
				this.scans = {};
			}
		}
	}

	#persistScans() {
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(SCANS_KEY, JSON.stringify(this.scans));
		} catch {
			// ignore quota errors
		}
	}

	get enabled(): boolean {
		return settings.get('mascotEnabled') !== '0';
	}
	get mode(): MascotMode {
		const v = settings.get('mascotMode');
		return v === 'logo' || v === 'roam' ? v : 'pagebar';
	}
	get quips(): MascotQuipMode {
		const v = settings.get('mascotQuips');
		return v === 'off' || v === 'cli' ? v : 'local';
	}
	get cli(): string {
		return settings.get('mascotCli') || '';
	}
	get model(): string {
		return settings.get('mascotModel') || '';
	}
	/** The language of what the cat says: its own setting, else the app's. */
	get lang(): Lang {
		const v = settings.get('mascotLang');
		return v === 'de' || v === 'en' ? v : lang.current;
	}
	get tone(): MascotTone {
		const v = settings.get('mascotTone');
		return v === 'sarcastic' || v === 'motivating' ? v : 'cheeky';
	}
	get codeContext(): MascotCodeContext {
		const v = settings.get('mascotCodeContext');
		return v === 'off' || v === 'full' ? v : 'keywords';
	}
	get keywords(): string {
		const v = settings.get('mascotKeywords');
		return v !== null && v.trim() ? v : DEFAULT_KEYWORDS;
	}
	get rules(): Record<string, MascotRule> {
		return settings.json<Record<string, MascotRule>>('mascotRules', {});
	}

	setRule(dir: string, rule: MascotRule | null) {
		const key = con.pk(dir);
		const next = { ...this.rules };
		if (!rule) delete next[key];
		else next[key] = rule;
		settings.setJson('mascotRules', next);
	}

	/** Finds a per-project rule for dir (also matches worktrees/subfolders of a configured repo). */
	ruleFor(dir: string): MascotRule | null {
		if (!dir) return null;
		const rules = this.rules;
		const key = con.pk(dir);
		if (rules[key]) return rules[key];
		const main = con.ginfo[key]?.main;
		if (main && rules[con.pk(main)]) return rules[con.pk(main)];
		// Prefix match for subfolders
		for (const [k, r] of Object.entries(rules)) {
			if (key.startsWith(k + '/') || key.startsWith(k + '\\')) return r;
		}
		return null;
	}

	async loadInfo(force = false) {
		if (this.infoLoading || (this.info && !force)) return;
		this.infoLoading = true;
		try {
			this.info = await get<MascotInfo>('mascotinfo');
		} catch {
			// ignore when server is unreachable
		} finally {
			this.infoLoading = false;
		}
	}

	/** Picks the most urgent page with finished (done) or waiting (needs) jobs. */
	findTarget(): MascotTarget | null {
		const pages = con.pages.filter((p) => !con.detached.includes(p.id));
		// Prioritize pages other than the currently open one, then fall back to any page.
		const ordered = [...pages.filter((p) => p.id !== con.page), ...pages.filter((p) => p.id === con.page)];

		const scan = (kind: 'needs' | 'done'): MascotTarget | null => {
			for (const p of ordered) {
				const st = con.pageState(p.id);
				if (!st[kind]) continue;
				const matching = con.tabs.filter(
					(t) =>
						con.pageOf(con.pk(t.dir)) === p.id &&
						(kind === 'needs' ? t.needsYou : !t.working && !t.needsYou && t.unread)
				);
				if (!matching.length) continue;
				const top = matching[0];
				const sig = `${p.id}:${kind}:${matching.map((t) => t.id).sort().join(',')}`;
				return {
					pageId: p.id,
					pageName: p.name,
					kind,
					count: matching.length,
					tabId: top.id,
					tabTitle: top.title,
					tabCli: top.kind || '',
					dir: top.dir,
					signature: sig
				};
			}
			// If user only uses ALL or has a single page, still check ALL when viewing settings/other tab.
			if (con.page === ALL) {
				const matching = con.tabs.filter((t) => (kind === 'needs' ? t.needsYou : !t.working && !t.needsYou && t.unread));
				if (matching.length) {
					const top = matching[0];
					const pageId = con.pageOf(con.pk(top.dir));
					const pageName = con.pages.find((p) => p.id === pageId)?.name || top.title;
					return {
						pageId,
						pageName,
						kind,
						count: matching.length,
						tabId: top.id,
						tabTitle: top.title,
						tabCli: top.kind || '',
						dir: top.dir,
						signature: `${pageId}:${kind}:${matching.map((t) => t.id).sort().join(',')}`
					};
				}
			}
			return null;
		};

		return scan('needs') || scan('done');
	}

	/** Scans a section locally for harmless keywords & task IDs and stores the result per section. */
	async scanSection(dir: string, force = false): Promise<LocalScanFacts | null> {
		if (!dir) return null;
		const key = con.pk(dir);
		const hit = this.scans[key];
		if (!force && hit && Date.now() - hit.at < SCAN_TTL_MS) return hit.facts;
		this.scanning = { ...this.scanning, [key]: true };
		try {
			const r = await get<{ facts: LocalScanFacts | null }>('mascotscan', { dir, keywords: this.keywords });
			if (r.facts) {
				this.scans = { ...this.scans, [key]: { at: Date.now(), facts: r.facts } };
				this.#persistScans();
			}
			return r.facts || null;
		} catch {
			return hit?.facts || null;
		} finally {
			const next = { ...this.scanning };
			delete next[key];
			this.scanning = next;
		}
	}

	/** Compact summary badge for Settings UI (e.g. "4× TODO · 2× temp fix · PRO-42"). */
	scanSummary(dir: string): string {
		const facts = this.scans[con.pk(dir)]?.facts;
		if (!facts) return '';
		const entries = Object.entries(facts.counts || {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
		const parts = entries.map(([k, n]) => `${n}× ${k}`);
		const task = facts.todos?.find((t) => t.task)?.task;
		if (task) parts.push(task);
		return parts.join(' · ');
	}

	/** The name the sidebar gives the section of a folder; a worktree belongs to its repository's. */
	sectionName(dir: string): string {
		if (!dir) return '';
		const root = con.ginfo[con.pk(dir)]?.main || dir;
		return con.grpNames[con.pk(root)] || root.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || root;
	}

	localCodeQuip(facts: LocalScanFacts | null, section = ''): string {
		if (!facts) return '';
		const project = section || facts.repo;
		const de = this.lang === 'de';
		if (facts.todos.length && (facts.dirtyCount === 0 || this.#pickIdx % 2 === 0)) {
			const item = facts.todos[this.#pickIdx++ % facts.todos.length];
			const where = `${project} (${item.file}:${item.line})`;
			const taskPart = item.task ? ` (${item.task})` : '';
			const pool = de
				? [
						`In ${where} liegt noch ein „${item.tag}“${taskPart} – soll ich schon mal Geburtstagskuchen holen?`,
						`Fauler Sack: „${item.tag}“${taskPart} in ${where} wartet immer noch auf dich.`,
						`Machst du das „${item.tag}“${taskPart} in ${where} irgendwann auch noch selbst?`
					]
				: [
						`There's a "${item.tag}"${taskPart} in ${where} about to celebrate its birthday — I'm bringing cake.`,
						`Lazy human: "${item.tag}"${taskPart} in ${where} is still waiting for you.`,
						`Ever gonna fix that "${item.tag}"${taskPart} in ${where} yourself?`
					];
			return pool[this.#pickIdx % pool.length];
		}
		if (facts.dirtyCount >= 2) {
			const f0 = facts.dirtyFiles[0] || facts.repo;
			const pool = de
				? [
						`Schon ${facts.dirtyCount} uncommittete Dateien in ${project} auf „${facts.branch}“ (u. a. ${f0}) – mutig.`,
						`In ${project} auf „${facts.branch}“ liegen ${facts.dirtyCount} geänderte Dateien rum. Committen wäre mal was.`
					]
				: [
						`${facts.dirtyCount} uncommitted files in ${project} on "${facts.branch}" (including ${f0}) — living dangerously.`,
						`${project}: "${facts.branch}" has ${facts.dirtyCount} dirty files. Ever heard of git commit?`
					];
			return pool[this.#pickIdx++ % pool.length];
		}
		return '';
	}

	localQuip(event: MascotEvent, pageName = '', facts: LocalScanFacts | null = null, section = ''): string {
		if ((event === 'idle' || event === 'poke') && facts) {
			const cq = this.localCodeQuip(facts, section);
			if (cq) return cq;
		}
		const key = event === 'test' ? 'poke' : event;
		const list = LOCAL_QUIPS[this.lang][key];
		const fn = list[this.#pickIdx++ % list.length];
		return fn(pageName || 'Glaring');
	}

	/** Gets a quip: respects per-project CLI & privacy rules, with instant local fallback. */
	async getQuip(
		opts: {
			event: MascotEvent;
			pageName?: string;
			tabTitle?: string;
			tabCli?: string;
			count?: number;
			dir?: string;
			forceCli?: boolean;
		}
	): Promise<{ text: string; via: string; ms?: number; error?: string }> {
		if (this.quips === 'off' && !opts.forceCli) return { text: '', via: 'off' };
		const rawDir = opts.dir || con.cur?.dir || con.secs[0] || '';
		const tabCli = opts.tabCli ?? con.cur?.kind ?? '';
		const rule = this.ruleFor(rawDir);
		const section = this.sectionName(rawDir);

		// Project rule: never call any AI CLI for this project! Local static keyword scan is 100% local & safe.
		if (rule?.mode === 'local' && !opts.forceCli) {
			const facts = await this.scanSection(rawDir);
			return { text: this.localQuip(opts.event, opts.pageName || opts.tabTitle, facts, section), via: facts ? 'local · scan' : 'local' };
		}

		// Determine effective CLI & model (project rule overrides global default).
		let cli = this.cli;
		let model = this.model;
		if (rule?.mode === 'cli' && rule.cli) {
			cli = rule.cli;
			model = rule.model ?? '';
		}
		const effectiveCli = cli || this.info?.installed?.[0] || '';

		// Determine contextMode:
		// - 'keywords' (default): sends ONLY harmless keyword counts & task numbers (no source code!) -> safe with any CLI!
		// - 'full': sends git diff/commits ONLY when explicitly allowed (same CLI or per-project CLI rule).
		// - 'off': sends nothing from the repo.
		let contextMode: MascotCodeContext = this.codeContext;
		let sendDir = rawDir;
		let cachedFacts: LocalScanFacts | null = null;
		if (rule?.mode === 'nocode' || contextMode === 'off') {
			contextMode = 'off';
			sendDir = '';
		} else if (contextMode === 'full') {
			const allowed = rule?.mode === 'cli' || !tabCli || !effectiveCli || tabCli === effectiveCli;
			if (!allowed) contextMode = 'keywords'; // Automatically downgrade to harmless keywords if CLI differs!
		}
		if (contextMode === 'keywords' && sendDir) {
			cachedFacts = await this.scanSection(sendDir);
		}

		const useCli = opts.forceCli || this.quips === 'cli';
		const now = Date.now();
		const minGap = opts.event === 'poke' ? POKE_COOLDOWN_MS : CLI_COOLDOWN_MS;
		if (useCli && (opts.forceCli || now - this.lastCliCall >= minGap)) {
			this.lastCliCall = now;
			this.quipBusy = true;
			try {
				const r = await post<{ ok?: boolean; busy?: boolean; text?: string; cli?: string; model?: string; ms?: number }>('mascotquip', {
					event: opts.event,
					pageName: opts.pageName || '',
					tabTitle: opts.tabTitle || '',
					project: section,
					count: opts.count || 1,
					dir: sendDir,
					contextMode,
					keywords: this.keywords,
					facts: contextMode === 'keywords' ? cachedFacts : undefined,
					lang: this.lang,
					tone: this.tone,
					cli,
					model
				});
				if (r.ok && r.text) {
					const via = r.model ? `${r.cli} · ${r.model}` : r.cli || 'cli';
					return { text: r.text, via, ms: r.ms };
				}
			} catch (e) {
				if (opts.forceCli) {
					return { text: '', via: 'error', error: e instanceof Error ? e.message : String(e) };
				}
			} finally {
				this.quipBusy = false;
			}
		}
		const facts = cachedFacts || (await this.scanSection(rawDir));
		return { text: this.localQuip(opts.event, opts.pageName || opts.tabTitle, facts, section), via: facts ? 'local · scan' : 'local' };
	}

	/** Jumps straight to the target page (and opens its finished/waiting tab). */
	jumpTo(target: MascotTarget) {
		if (con.page !== target.pageId) con.page = target.pageId;
		if (target.tabId) con.selectTab(target.tabId);
	}
}

export const mascot = new MascotStore();
