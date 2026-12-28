<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import Square from '@lucide/svelte/icons/square';
	import { t } from '#lib/i18n.svelte.js';
	import { fmtDur } from '#lib/format.js';
	import { con } from './store.svelte.js';
	import { subagents, type Subagent } from './subagents.svelte.js';
	import type { Tab } from './tab.svelte.js';

	// The subagents of a tab's AI CLI, below its card.
	let { tab }: { tab: Tab } = $props();

	const view = $derived(subagents.view(tab.id));
	const seconds = (a: Subagent) => Math.max(0, Math.round(((a.status === 'running' ? subagents.now : a.endedAt) - a.startedAt) / 1000));
	const label = (s: Subagent['status']) => ({ running: t.subagent_running(), done: t.subagent_done(), failed: t.subagent_failed(), stopped: t.subagent_stopped() })[s];
	function show(a: Subagent) {
		con.selectTab(tab.id);
		if (con.act === tab.id) subagents.show(tab.id, tab.kind, a.id);
	}
	const isOpen = (a: Subagent) => con.act === tab.id && subagents.open?.tab === tab.id && subagents.open.agent === a.id;
	const link = 'cursor-pointer text-[10.5px] text-dim-2 transition-colors hover:text-link hover:underline';
</script>

{#if view.rows.length}
	<div class="ml-5 flex flex-col border-l border-line-2 pl-1.5" data-subagents={tab.id}>
		{#each view.rows as { agent, depth } (agent.id)}
			<button
				class="flex cursor-pointer items-center gap-1.5 rounded-md py-0.5 pr-2 text-left text-[11.5px] transition-colors {isOpen(agent) ? 'bg-sel text-foreground' : 'text-dim hover:bg-hover hover:text-foreground'}"
				style:padding-left="{0.375 + depth * 0.75}rem"
				title="{agent.description}&#10;{agent.type} · {label(agent.status)}"
				onclick={() => show(agent)}
				data-sub={agent.id}
				data-sub-status={agent.status}
			>
				{#if agent.status === 'running'}
					<span class="spin flex-none"></span>
				{:else if agent.status === 'done'}
					<Check class="size-3 flex-none text-ok" />
				{:else if agent.status === 'failed'}
					<X class="size-3 flex-none text-err" />
				{:else}
					<Square class="size-3 flex-none text-dim-2" />
				{/if}
				<span class="min-w-0 flex-1 truncate">{agent.description || agent.type || agent.id}</span>
				{#if agent.type}<span class="max-w-[72px] flex-none truncate text-[10px] text-dim-2">{agent.type}</span>{/if}
				<span class="flex-none text-[10px] text-dim-2 tabular-nums">{fmtDur(seconds(agent))}</span>
			</button>
		{/each}
		{#if view.finished}
			<div class="flex gap-3 px-1.5 py-0.5">
				{#if view.more}<button class={link} onclick={() => subagents.toggle(tab.id)} data-sub-more>{view.expanded ? t.subagent_show_less() : t.subagent_show_finished({ count: String(view.more) })}</button>{/if}
				<button class="{link} ml-auto" onclick={() => subagents.clear(tab.id)} data-sub-clear>{t.subagent_clear()}</button>
			</div>
		{/if}
	</div>
{/if}
