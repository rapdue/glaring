<script lang="ts">
	import { AGENTS, isAgent } from '#lib/agents.js';

	// Round icon of an AI CLI (its colour and logo), or of a shell (its short text).
	// plain: the logo alone, without the circle; muted: in grey instead of its colour.
	let { kind, fallback = '>_', size = 24, dim = false, plain = false, muted = false }: { kind: string; fallback?: string; size?: number; dim?: boolean; plain?: boolean; muted?: boolean } = $props();
	const a = $derived(isAgent(kind) ? AGENTS[kind] : null);
</script>

<span
	class={['inline-flex flex-none items-center justify-center font-mono font-bold', plain ? (a && !muted ? '' : 'text-dim') : ['rounded-full', a ? 'text-white' : 'bg-[#2e2e2e] text-[#ccc]']]}
	style:width="{size}px"
	style:height="{size}px"
	style:font-size="{size < 22 ? 9.5 : 10}px"
	style:background={plain ? undefined : a?.color}
	style:color={plain && !muted ? a?.color : undefined}
	style:opacity={dim ? 0.35 : 1}
	data-agent={kind || 'shell'}
>
	{#if a}<span class="block" style:width="{Math.round(size * (plain ? 1 : 0.58))}px" style:height="{Math.round(size * (plain ? 1 : 0.58))}px">{@html a.icon}</span>{:else}{fallback}{/if}
</span>

<style>
	span :global(svg) {
		width: 100%;
		height: 100%;
		display: block;
	}
</style>
