<script lang="ts">
	import { onMount } from 'svelte';
	import { Popover } from 'bits-ui';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import { get } from '#lib/api.js';
	import { AGENT_IDS, AGENTS as AG, type Agent } from '#lib/agents.js';
	import { t } from '#lib/i18n.svelte.js';
	import { fmtAgo, fmtDur, fmtUntil } from '#lib/format.js';
	import { con } from './store.svelte.js';
	import AgentIcon from './AgentIcon.svelte';

	const AGENTS = AG as Record<string, Agent>;
	// Bottom of the sidebar: how much of its plan each logged-in AI CLI has used, with a card for the
	// details and its usage command or page, and today's running time per CLI.
	const USAGE: { k: string; cmd?: string; url?: string }[] = [
		{ k: 'claude', cmd: '/usage', url: 'https://claude.ai/settings/usage' },
		{ k: 'agy', cmd: '/usage' },
		{ k: 'copilot', url: 'https://github.com/settings/copilot' },
		{ k: 'codex', cmd: '/status', url: 'https://chatgpt.com/codex/settings/usage' }
	];

	type Win = { id: string; scope?: string; pct: number; resetsAt: number };
	type Limit = { plan: string; at: number; windows: Win[] };
	let limits = $state<Record<string, Limit>>({});
	let now = $state(Date.now());
	let loading = $state(false);
	let open = $state('');
	// Logged in (the server lists those). Antigravity cannot always say so: installed counts.
	const quick = $derived(USAGE.filter((u) => limits[u.k] || (u.k === 'agy' && con.shells.some((s) => s.id === u.k))));
	async function load(fresh = false) {
		loading = true;
		try {
			limits = await get<Record<string, Limit>>('limits', { fresh });
		} catch {
			// The last numbers stay.
		}
		now = Date.now();
		loading = false;
	}
	onMount(() => {
		load();
		const timer = setInterval(() => !document.hidden && load(), 60000);
		return () => clearInterval(timer);
	});
	/** The window that is closest to its limit. */
	const top = (l?: Limit) => l?.windows.length ? l.windows.reduce((a, b) => (b.pct > a.pct ? b : a)) : undefined;
	const short = (id: string) => (id.startsWith('week') ? t.limits_week_short() : id === 'credits' || id === 'limit' ? '' : id);
	const long = (w: Win): string =>
		[w.scope, ({ week: t.limits_weekly(), credits: t.limits_credits(), chat: 'Chat', completions: 'Completions', limit: 'Limit' } as Record<string, string>)[w.id] || w.id].filter(Boolean).join(' · ');
	const until = (w: Win) => (w.resetsAt > now ? fmtUntil(w.resetsAt - now) : '');
	const color = (pct: number) => (pct >= 90 ? '#ef4444' : pct >= 75 ? '#f59e0b' : '#10b981');
	const cap = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);

	const items = $derived.by(() => {
		const sec = con.aiTime.sec;
		const list: { k: string; l: string; c: string }[] = AGENT_IDS.filter((k) => k !== 'opencode' || sec.opencode > 0 || con.shells.some((s) => s.id === k)).map((k) => ({ k, l: AGENTS[k].short, c: AGENTS[k].color }));
		if (sec.shell > 0) list.push({ k: 'shell', l: 'Shell', c: '#888' });
		return list.sort((a, b) => (sec[b.k] || 0) - (sec[a.k] || 0));
	});
</script>

<div class="flex-none border-t border-line bg-panel-2/60 px-3 pt-2.5 pb-3" data-usage>
	{#if quick.length}
		<div class="mb-1 flex items-center text-[10.5px] font-semibold tracking-wider text-dim uppercase">
			<span>{t.usage()}</span>
			<button class="ml-auto rounded-md p-1 text-dim transition-colors hover:bg-hover-2 hover:text-foreground" title={t.limits_refresh()} onclick={() => load(true)}><RefreshCw class="size-3 {loading ? 'animate-spin' : ''}" /></button>
		</div>
		<div class="-mx-1.5 mb-2.5 flex flex-col" data-limits>
			{#each quick as u (u.k)}
				{const l = $derived(limits[u.k])}
				{const w = $derived(top(l))}
				<Popover.Root bind:open={() => open === u.k, (o) => (open = o ? u.k : '')}>
					<Popover.Trigger class="flex w-full cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-[11.5px] text-dim transition-colors hover:bg-hover-2 data-[state=open]:bg-hover-2" data-k={u.k}>
						<AgentIcon kind={u.k} size={16} />
						<span class="truncate text-foreground/90">{AGENTS[u.k].short}</span>
						{#if w}
							<span class="ml-auto flex-none text-[10.5px] tabular-nums">{[until(w), short(w.id)].filter(Boolean).join(' · ')}</span>
							<span class="h-1 w-9 flex-none overflow-hidden rounded-full bg-line-2"><span class="block h-full" style:width="{w.pct}%" style:background={color(w.pct)}></span></span>
							<span class="w-8 flex-none text-right font-mono text-[11px] text-foreground/90 tabular-nums">{Math.round(w.pct)}%</span>
						{:else}
							<span class="ml-auto w-8 flex-none text-right">–</span>
						{/if}
					</Popover.Trigger>
					<Popover.Portal>
						<Popover.Content class="z-50 w-[280px] rounded-xl border border-line-2 bg-popover/95 p-3 text-[12px] shadow-2xl shadow-black/60 backdrop-blur-md outline-none" side="right" align="end" sideOffset={10} collisionPadding={8} data-limit-card={u.k}>
							<div class="flex items-center gap-2">
								<AgentIcon kind={u.k} size={16} />
								<span class="font-semibold">{AGENTS[u.k].short}</span>
								{#if l?.plan}<span class="text-dim">· {cap(l.plan)}</span>{/if}
							</div>
							{#if l?.windows.length}
								<div class="mt-0.5 text-[11px] text-dim">{t.limits_updated({ time: fmtAgo(l.at, now) })}</div>
								{#each l.windows as win (win.id + (win.scope || ''))}
									<div class="mt-2.5 flex items-baseline gap-1">
										<span class="font-semibold">{long(win)}</span>
										{#if until(win)}<span class="text-dim">· {t.limits_resets({ time: until(win) })}</span>{/if}
										<span class="ml-auto font-mono tabular-nums">{Math.round(win.pct)}%</span>
									</div>
									<div class="mt-1 h-1.5 overflow-hidden rounded-full bg-line-2"><div class="h-full" style:width="{win.pct}%" style:background={color(win.pct)}></div></div>
								{/each}
							{:else}
								<div class="mt-2 text-dim">{t.limits_none()}</div>
							{/if}
							<div class="mt-3 flex items-center gap-3 border-t border-line-2 pt-2 text-dim">
								{#if u.cmd}
									<button class="cursor-pointer hover:text-foreground" onclick={() => ((open = ''), con.sendUsage(u.k, u.cmd!, u.url))}>{u.cmd}</button>
								{/if}
								{#if u.url}<a class="hover:text-foreground" href={u.url} target="_blank" rel="noopener">{t.limits_page()} ↗</a>{/if}
								<a class="ml-auto hover:text-foreground" href="/analytics">{t.limits_history()}</a>
							</div>
						</Popover.Content>
					</Popover.Portal>
				</Popover.Root>
			{/each}
		</div>
	{/if}
	<div class="mb-1.5 flex items-center text-[10.5px] font-semibold tracking-wider text-dim uppercase">
		<span>{t.running_today()}</span>
		<button class="ml-auto rounded-md p-1 text-dim transition-colors hover:bg-hover-2 hover:text-foreground" title={t.reset_today_tip()} onclick={() => con.resetAiTime()}><RotateCcw class="size-3" /></button>
	</div>
	<div class="grid grid-cols-2 gap-x-3 gap-y-1" data-aitime>
		{#each items as it (it.k)}
			<div class="flex items-center gap-1.5 text-[11.5px] text-dim" data-k={it.k}>
				<span class="size-2 flex-none rounded-full" style:background={it.c}></span><span class="truncate">{it.l}</span><span class="ml-auto font-mono text-[11px] text-foreground/90 tabular-nums">{fmtDur(con.aiTime.sec[it.k] || 0)}</span>
			</div>
		{/each}
	</div>
</div>
