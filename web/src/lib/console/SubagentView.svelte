<script lang="ts">
	import { onMount, tick } from 'svelte';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import { post } from '#lib/api.js';
	import { t } from '#lib/i18n.svelte.js';
	import { fmtDur } from '#lib/format.js';
	import { subagents, type Subagent, type SubagentEntry, type SubagentLog } from './subagents.svelte.js';

	// What a subagent does, as it happens. Read only: it cannot be typed to from here.
	let { tab, kind, agent }: { tab: string; kind: string; agent: string } = $props();

	let info = $state.raw<Subagent | null>(null);
	let entries = $state.raw<SubagentEntry[]>([]);
	let answer = $state<number | null>(null);
	let truncated = $state(false);
	let gone = $state(false);
	let box: HTMLDivElement;

	const status = (s: Subagent['status']) => ({ running: t.subagent_running(), done: t.subagent_done(), failed: t.subagent_failed(), stopped: t.subagent_stopped() })[s];
	const duration = $derived(info ? fmtDur(Math.max(0, Math.round(((info.status === 'running' ? subagents.now : info.endedAt) - info.startedAt) / 1000))) : '');

	onMount(() => {
		let after = -1, busy = false, stopped = false;
		const load = async () => {
			if (busy || document.hidden) return;
			busy = true;
			try {
				const log = await post<SubagentLog>('subagent', { tab, kind, agent, after });
				if (stopped) return;
				gone = !!log.gone;
				if (log.gone) return;
				info = log.agent!;
				answer = log.answer ?? null;
				truncated = !!log.truncated;
				if (log.entries!.length) {
					// Follow the end, unless the user has scrolled up.
					const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
					after = log.entries![log.entries!.length - 1].seq;
					entries = [...entries, ...log.entries!].slice(-500);
					await tick();
					if (atEnd) box.scrollTop = box.scrollHeight;
				}
			} catch {
				/* try again */
			} finally {
				busy = false;
			}
		};
		// Keys must not go on into the hidden terminal.
		box.focus();
		load();
		const id = setInterval(load, 1500);
		return () => ((stopped = true), clearInterval(id));
	});

	const head = 'mb-1 text-[10.5px] font-semibold tracking-wider text-dim uppercase';
	const pre = 'font-mono text-[11.5px] leading-relaxed break-words whitespace-pre-wrap';
</script>

<div class="flex min-h-0 flex-1 flex-col" data-subagent-view={agent}>
	<header class="flex flex-none items-center gap-2 border-b border-line px-3 py-1.5">
		<button class="flex-none rounded-md border border-line-2 bg-secondary px-2 py-1 text-[12.5px] font-medium text-foreground transition-colors hover:bg-hover-2" onclick={() => subagents.close()} data-sub-back><ArrowLeft class="mr-1 inline size-3.5" />{t.subagent_back()}</button>
		<span class="truncate text-[12.5px] font-medium text-foreground">{info?.description || agent}</span>
		{#if info}
			<span class="flex-none text-[11px] text-dim">{info.type}</span>
			<span class="flex-none text-[11px] tabular-nums {info.status === 'running' ? 'text-warn' : info.status === 'done' ? 'text-ok' : 'text-dim'}" data-sub-state>{status(info.status)} · {duration}</span>
		{/if}
		<span class="ml-auto flex-none rounded-full border border-line px-2 py-0.5 text-[10.5px] text-dim">{t.subagent_readonly()}</span>
	</header>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="min-h-0 flex-1 overflow-y-auto outline-none" tabindex="0" bind:this={box}>
		<div class="flex w-full flex-col gap-2 p-4">
			{#if gone}<p class="text-[12px] text-dim" data-sub-gone>{t.subagent_gone()}</p>{/if}
			{#if truncated}<p class="text-[11px] text-dim">{t.subagent_truncated()}</p>{/if}
			{#each entries as e (e.seq)}
				{#if e.kind === 'prompt'}
					<section class="rounded-xl border border-line-2 bg-panel p-3" data-sub-entry="prompt">
						<div class={head}>{t.subagent_task()}</div>
						{#if e.encrypted}<p class="text-[12px] text-dim">{t.subagent_encrypted()}</p>{:else}<div class="{pre} text-foreground">{e.text}</div>{/if}
					</section>
				{:else if e.kind === 'text'}
					<section class={e.seq === answer ? 'rounded-xl border border-link-border bg-link-bg p-3' : 'px-1'} data-sub-entry={e.seq === answer ? 'answer' : 'text'}>
						{#if e.seq === answer}<div class="{head} !text-link">{t.subagent_answer()}</div>{/if}
						<div class="text-[12.5px] leading-relaxed break-words whitespace-pre-wrap text-foreground">{e.text}</div>
					</section>
				{:else if e.kind === 'tool'}
					<div class="flex min-w-0 items-baseline gap-2 px-1" data-sub-entry="tool">
						<span class="flex-none rounded bg-field px-1.5 py-px font-mono text-[11px] font-semibold text-foreground">{e.name}</span>
						<span class="{pre} min-w-0 text-dim">{e.text}</span>
					</div>
				{:else}
					<div class="{pre} ml-3 max-h-24 overflow-y-auto border-l-2 pl-2.5 {e.error ? 'border-err text-err' : 'border-line-2 text-dim-2'}" data-sub-entry="result">{e.text}</div>
				{/if}
			{:else}
				{#if !gone}<p class="text-[12px] text-dim">{t.subagent_empty()}</p>{/if}
			{/each}
		</div>
	</div>
</div>
