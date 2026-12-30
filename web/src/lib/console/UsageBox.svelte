<script lang="ts">
	import { Popover } from 'bits-ui';
	import ArrowUpDown from '@lucide/svelte/icons/arrow-up-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import { get } from '#lib/api.js';
	import { AGENT_IDS, AGENTS as AG, type Agent } from '#lib/agents.js';
	import { t } from '#lib/i18n.svelte.js';
	import { settings } from '#lib/settings.svelte.js';
	import { fmtAgo, fmtDur, fmtUntil } from '#lib/format.js';
	import { con } from './store.svelte.js';
	import UsageIcon from './UsageIcon.svelte';

	const AGENTS = AG as Record<string, Agent>;
	// Bottom of the sidebar: one line with how much of its plan each logged-in AI CLI has used. A click
	// on it opens them with their reset times, a card for the one pointed at, and today's running time.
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
	let open = $state(false);
	let content = $state<HTMLElement | null>(null);
	/** The CLI whose card is shown. */
	let sel = $state('');
	// The server asks the vendors no more often than it has to, however often the page asks it.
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
	$effect(() => {
		load();
		const timer = setInterval(() => !document.hidden && load(), 60000);
		return () => clearInterval(timer);
	});
	$effect(() => {
		if (!open) sel = '';
	});
	/** The window that is closest to its limit. */
	const top = (l?: Limit) => (l?.windows.length ? l.windows.reduce((a, b) => (b.pct > a.pct ? b : a)) : undefined);
	// Logged in (the server lists those). Antigravity cannot always say so: installed counts.
	// The tightest first.
	const rows = $derived(
		USAGE.filter((u) => limits[u.k] || (u.k === 'agy' && con.shells.some((s) => s.id === u.k))).sort((a, b) => (top(limits[b.k])?.pct ?? -1) - (top(limits[a.k])?.pct ?? -1))
	);
	/** Show what is used, or what is left. */
	const left = $derived(settings.get('usageLeft') === '1');
	const shown = (pct: number) => Math.round(left ? 100 - pct : pct);
	const short = (id: string) => (id.startsWith('week') ? t.limits_week_short() : id === 'credits' || id === 'limit' ? '' : id);
	const long = (w: Win): string =>
		[w.scope, ({ week: t.limits_weekly(), credits: t.limits_credits(), chat: 'Chat', completions: 'Completions', limit: 'Limit' } as Record<string, string>)[w.id] || w.id].filter(Boolean).join(' · ');
	const until = (w: Win) => (w.resetsAt > now ? fmtUntil(w.resetsAt - now) : '');
	const color = (pct: number) => (pct >= 90 ? '#ef4444' : pct >= 75 ? '#f59e0b' : '#10b981');
	const cap = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);

	const head = 'rounded-md p-1 text-dim transition-colors hover:bg-hover-2 hover:text-foreground';
	const tile = 'flex size-5 flex-none items-center justify-center rounded-md bg-hover-2';
	const panel = 'rounded-xl border border-line-2 bg-popover text-[12px] shadow-2xl shadow-black/60';

	const items = $derived.by(() => {
		const sec = con.aiTime.sec;
		const list: { k: string; l: string; c: string }[] = AGENT_IDS.filter((k) => k !== 'opencode' || sec.opencode > 0 || con.shells.some((s) => s.id === k)).map((k) => ({ k, l: AGENTS[k].short, c: AGENTS[k].color }));
		if (sec.shell > 0) list.push({ k: 'shell', l: 'Shell', c: '#888' });
		return list.sort((a, b) => (sec[b.k] || 0) - (sec[a.k] || 0));
	});
</script>

{#snippet bar(pct: number, cls: string)}
	<span class="block overflow-hidden rounded-full bg-line-2 {cls}"><span class="block h-full" style:width="{shown(pct)}%" style:background={color(pct)}></span></span>
{/snippet}

<!-- Laid out as Orca's status bar: from the left, the logos plain, the refresh right after them.
     In a narrow sidebar the words go first. -->
<div class="@container flex flex-none items-center gap-2 border-t border-line bg-panel-2/60 px-2 py-1.5" data-usage>
	<Popover.Root bind:open>
		<Popover.Trigger class="flex min-w-0 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-1.5 py-0.5 text-left text-[12px] whitespace-nowrap transition-colors hover:bg-hover-2 data-[state=open]:bg-hover-2" title="{t.usage()} · {left ? t.limits_left() : t.limits_used()}" data-usage-open>
			{#if rows.length}
				<span class={['text-dim', !left && '@max-[320px]:hidden']}>{left ? t.limits_left() : t.limits_used()}</span>
				{#each rows as u (u.k)}
					{const w = $derived(top(limits[u.k]))}
					<span class="flex items-center gap-[5px] tabular-nums" data-chip={u.k}>
						<UsageIcon kind={u.k} />
						{#if w}
							<span class="text-foreground">{shown(w.pct)}<span class="text-[0.82em] opacity-70">%</span>{#if short(w.id)}<span class="text-dim @max-[260px]:hidden">{' ' + short(w.id)}</span>{/if}</span>
						{:else}
							<span class="text-dim">–</span>
						{/if}
					</span>
				{/each}
			{:else}
				<span class="text-dim">{t.usage()}</span>
			{/if}
		</Popover.Trigger>
		<Popover.Portal>
			<Popover.Content bind:ref={content} onOpenAutoFocus={(e) => (e.preventDefault(), content?.focus())} class="{panel} relative z-50 w-[370px] max-w-[calc(100vw-16px)] outline-none" side="top" align="start" sideOffset={6} collisionPadding={8} data-limits>
				<div class="flex items-center gap-1.5 border-b border-line-2 px-3 py-2.5">
					<span class="text-[13px] font-semibold">{t.usage()}</span>
					<span class="mr-auto text-dim">· {t.limits_all()}</span>
				</div>
				<div class="flex flex-col p-1">
					{#each rows as u (u.k)}
						{const l = $derived(limits[u.k])}
						{const w = $derived(top(l))}
						<button class="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-left {sel === u.k ? 'bg-hover-2' : ''}" onpointerenter={() => (sel = u.k)} onfocus={() => (sel = u.k)} onclick={() => (sel = u.k)} data-k={u.k}>
							<span class={tile}><UsageIcon kind={u.k} /></span>
							<span class="min-w-0 flex-1 truncate"><span class="font-semibold">{AGENTS[u.k].short}</span>{#if l?.plan}<span class="text-dim"> · {cap(l.plan)}</span>{/if}</span>
							{#if w}
								<span class="flex-none text-[11px] text-dim tabular-nums">{[until(w), w.scope, short(w.id)].filter(Boolean).join(' · ')}</span>
								{@render bar(w.pct, 'h-1.5 w-12 flex-none')}
								<span class="w-9 flex-none text-right font-semibold tabular-nums">{shown(w.pct)}%</span>
							{:else}
								<span class="w-9 flex-none text-right text-dim">–</span>
							{/if}
							<ChevronRight class="size-3.5 flex-none text-dim" />
						</button>
					{:else}
						<div class="px-2 py-2 text-dim">{loading ? t.limits_loading() : t.limits_empty()}</div>
					{/each}
				</div>
				<div class="border-t border-line-2 px-3 py-2.5" role="group" onpointerenter={() => (sel = '')}>
					<div class="mb-1.5 flex items-center text-[10.5px] font-semibold tracking-wider text-dim uppercase">
						<span class="mr-auto">{t.running_today()}</span>
					</div>
					<div class="grid grid-cols-2 gap-x-4 gap-y-1" data-aitime>
						{#each items as it (it.k)}
							<div class="flex items-center gap-1.5 text-[11.5px] text-dim" data-k={it.k}>
								<span class="size-2 flex-none rounded-full" style:background={it.c}></span><span class="truncate">{it.l}</span><span class="ml-auto font-mono text-[11px] text-foreground/90 tabular-nums">{fmtDur(con.aiTime.sec[it.k] || 0)}</span>
							</div>
						{/each}
					</div>
				</div>
				<a class="flex items-center border-t border-line-2 px-3 py-2.5 hover:bg-hover-2" href="/analytics" onpointerenter={() => (sel = '')}>
					<span class="mr-auto">{t.limits_history()}</span><ChevronRight class="size-3.5 text-dim" />
				</a>

				{#each rows.filter((u) => u.k === sel) as u (u.k)}
					{const l = $derived(limits[u.k])}
					<div class="{panel} absolute bottom-0 left-full ml-2 w-[320px] p-3 max-[760px]:static max-[760px]:m-1 max-[760px]:w-auto" data-limit-card={u.k}>
						<div class="flex items-center gap-2">
							<UsageIcon kind={u.k} size={15} />
							<span class="mr-auto text-[13px] font-semibold">{AGENTS[u.k].short}</span>
							{#if l?.at}<span class="text-[11px] text-dim">{t.limits_updated({ time: fmtAgo(l.at, now) })}</span>{/if}
						</div>
						{#if l?.windows.length}
							<div class="mt-2 rounded-lg border border-line-2 p-2.5">
								<div class="flex justify-end">
									<button class="flex cursor-pointer items-center gap-1 text-[11px] text-dim hover:text-foreground" onclick={() => settings.set('usageLeft', left ? '' : '1')} data-usage-mode>
										{left ? t.limits_left() : t.limits_used()}<ArrowUpDown class="size-3" />
									</button>
								</div>
								{#each l.windows as win (win.id + (win.scope || ''))}
									<div class="mt-2 flex items-baseline gap-1">
										<span class="font-semibold">{long(win)}</span>
										{#if until(win)}<span class="text-dim">· {t.limits_resets({ time: until(win) })}</span>{/if}
										<span class="ml-auto font-semibold tabular-nums">{shown(win.pct)}%</span>
									</div>
									{@render bar(win.pct, 'mt-1 h-1.5')}
								{/each}
							</div>
						{:else}
							<div class="mt-2 text-dim">{t.limits_none()}</div>
						{/if}
						<div class="mt-2.5 flex items-center gap-3 text-dim">
							{#if u.cmd}
								<button class="cursor-pointer hover:text-foreground" onclick={() => ((open = false), con.sendUsage(u.k, u.cmd!, u.url))}>{u.cmd}</button>
							{/if}
							{#if u.url}<a class="ml-auto hover:text-foreground" href={u.url} target="_blank" rel="noopener">{t.limits_page()} ↗</a>{/if}
						</div>
					</div>
				{/each}
			</Popover.Content>
		</Popover.Portal>
	</Popover.Root>
	<button class="{head} flex-none" title={t.limits_refresh()} data-usage-refresh onclick={() => load(true)}><RefreshCw class="size-3.5 {loading ? 'animate-spin' : ''}" /></button>
</div>
