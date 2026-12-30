<script lang="ts">
	import Forward from '@lucide/svelte/icons/forward';
	import Pencil from '@lucide/svelte/icons/pencil';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import X from '@lucide/svelte/icons/x';
	import { t } from '#lib/i18n.svelte.js';
	import { fmtDur } from '#lib/format.js';
	import { con } from './store.svelte.js';
	import { menu } from './menu.svelte.js';
	import AgentIcon from './AgentIcon.svelte';
	import InlineEdit from './InlineEdit.svelte';
	import type { Tab } from './tab.svelte.js';

	let { tab }: { tab: Tab } = $props();

	const active = $derived(tab.id === con.act && !con.gitRepo && !con.filesDir);
	const unr = $derived(tab.unread && !tab.working);
	const renaming = $derived(con.renaming?.kind === 'tab' && con.renaming.id === tab.id);
	const look = $derived(
		tab.working
			? active
				? 'bg-amber-500/[0.16]'
				: 'bg-amber-500/[0.08] hover:bg-amber-500/[0.12]'
			: unr
				? active
					? 'bg-sel'
					: 'bg-link/[0.06] hover:bg-link/[0.11]'
				: active
					? 'bg-sel text-foreground'
					: 'hover:bg-hover'
	);
	const dot = $derived(
		tab.working ? 'bg-warn animate-pulse' : tab.attention ? (tab.attention.state === 'error' ? 'bg-err' : 'bg-warn') : tab.unread ? 'bg-link shadow-[0_0_0_2px_rgba(68,147,248,0.28)]' : tab.status === 'on' ? 'bg-ok' : tab.status === 'err' ? 'bg-err' : 'bg-dim-2'
	);
	// Restart ends what runs in the tab: with an AI CLI or work going on it takes a second click.
	let armed = $state(false);
	let armTimer: ReturnType<typeof setTimeout> | undefined;
	function restart() {
		clearTimeout(armTimer);
		if (!armed && tab.status === 'on' && (tab.kind || tab.working)) {
			armed = true;
			armTimer = setTimeout(() => (armed = false), 4000);
			return;
		}
		armed = false;
		con.restartTab(tab);
	}
	const btn = 'flex size-5 flex-none items-center justify-center rounded-md text-dim transition-colors hover:bg-hover-2 hover:text-foreground';
</script>

<div
	class="group relative flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 transition-colors {look}"
	role="button"
	tabindex="-1"
	onclick={() => con.selectTab(tab.id)}
	ondblclick={() => (con.renaming = { kind: 'tab', id: tab.id })}
	onkeydown={() => {}}
	data-id={tab.id}
	data-active={active || undefined}
>
	<div class="relative flex size-6 flex-none items-center justify-center">
		<AgentIcon kind={tab.kind} size={16} plain />
		<span class="absolute -right-0.5 -bottom-0.5 z-[2] size-[9px] rounded-full border-2 {active && !tab.working ? 'border-sel' : 'border-card'} {dot}" data-status={tab.status}></span>
	</div>
	<div class="min-w-0 flex-1">
		{#if renaming}
			<InlineEdit value={tab.title} onsave={(v) => con.renameTab(tab.id, v)} ondone={() => (con.renaming = null)} />
		{:else}
			<div class="truncate text-[12.5px] font-medium {tab.working ? 'text-warn-text' : unr ? 'text-link' : 'text-foreground'}" data-title>{tab.title}{#if tab.yolo}<span class="ml-1.5 rounded bg-warn/15 px-1 py-px font-mono text-[10px] font-normal text-warn" data-yolo-badge>yolo</span>{/if}</div>
		{/if}
		{#if tab.attention?.msg}
			<div class="truncate text-[11px] {tab.attention.state === 'error' ? 'text-err' : 'text-dim'}" title={tab.attention.msg} data-attention>{tab.attention.msg}</div>
		{/if}
		{#if tab.next}
			<div class="truncate text-[11px] text-link" data-next>{t.tab_next({ name: tab.next })}</div>
		{/if}
	</div>
	{#if tab.ask}
		<button class="flex-none rounded-full bg-link-bg px-1.5 py-px text-[10px] font-semibold text-link ring-1 ring-link-border mr-24" onclick={(e) => (e.stopPropagation(), con.openAsk(tab.id))} data-asks>{t.questions_count({ count: String(tab.ask.questions.length) })}</button>
	{:else if tab.working}
		<span class="spin"></span><span class="flex-none rounded-full bg-amber-500/15 px-1.5 py-px text-[10px] font-semibold text-warn-text tabular-nums" data-running
			>{tab.runSec ? t.running_for({ time: fmtDur(tab.runSec) }) : t.running()}</span
		>
	{:else if tab.attention}
		<span class="flex-none rounded-full px-1.5 py-px text-[10px] font-semibold {tab.attention.state === 'error' ? 'bg-err/15 text-err' : 'bg-amber-500/15 text-warn-text'}" data-needs={tab.attention.state}>{tab.attention.state === 'error' ? t.tab_error() : t.tab_waiting()}</span>
	{:else if unr}
		<span class="flex-none rounded-full bg-link-bg px-1.5 py-px text-[10px] font-semibold text-link" data-done>{t.done()}</span>
	{/if}
	<span class="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5 rounded-md pl-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 {active && !tab.working ? 'bg-sel/95 shadow-[-8px_0_10px_var(--color-sel)]' : 'bg-hover/95 shadow-[-8px_0_10px_var(--color-hover)]'}">
		{#if tab.kind}
			<button class={btn} title={t.hand_over()} aria-label={t.hand_over()} onclick={(e) => (e.stopPropagation(), menu.toggle({ type: 'handover', tab: tab.id, anchor: e.currentTarget }))} data-hand-over><Forward class="size-3" /></button>
		{/if}
		<button class={btn} title={t.rename_session()} onclick={(e) => (e.stopPropagation(), (con.renaming = { kind: 'tab', id: tab.id }))}><Pencil class="size-3" /></button>
		<button class="{btn} {armed ? '!bg-err/15 !text-err' : ''}" title={armed ? t.restart_confirm() : t.restart() + ': ' + t.restart_tip()} onclick={(e) => (e.stopPropagation(), restart())} data-tab-restart><RotateCw class="size-3" /></button>
		<button class={btn} title={t.close()} onclick={(e) => (e.stopPropagation(), con.closeTab(tab.id))} data-close><X class="size-3.5" /></button>
	</span>
</div>
