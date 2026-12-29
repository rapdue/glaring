<script lang="ts">
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import X from '@lucide/svelte/icons/x';
	import { t } from '#lib/i18n.svelte.js';
	import { viewUrl, type FolderView } from './folder-views.js';

	// A web page set up in the settings, for the folder of the open tab.
	let { view, folder, onclose }: { view: FolderView; folder: string; onclose: () => void } = $props();

	const url = $derived(viewUrl(view.url, folder, location.origin));
	let reloads = $state(0);
	const btn = 'flex size-6 flex-none items-center justify-center rounded-md text-dim transition-colors hover:bg-hover-2 hover:text-foreground';
</script>

<div class="flex h-full min-h-0 flex-col" data-folder-view={view.name}>
	<div class="flex flex-none items-center gap-1.5 border-b border-line px-3 py-1">
		<span class="min-w-0 flex-1 truncate font-mono text-[11px] text-dim-2" title={url}>{url}</span>
		{#if url}
			<button class={btn} title={t.view_reload()} aria-label={t.view_reload()} onclick={() => reloads++}><RotateCw class="size-3.5" /></button>
			<a class={btn} href={url} target="_blank" rel="noopener noreferrer" title={t.view_open()} aria-label={t.view_open()}><ExternalLink class="size-3.5" /></a>
		{/if}
		<button class={btn} title={t.close()} aria-label={t.close()} onclick={onclose}><X class="size-3.5" /></button>
	</div>
	{#if url}
		{#key url + reloads}
			<!-- allow-same-origin: the page keeps its own origin (never Glaring's, see viewUrl). -->
			<iframe class="min-h-0 w-full flex-1 bg-white" src={url} title={view.name} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads" referrerpolicy="no-referrer"></iframe>
		{/key}
	{:else}
		<p class="p-4 text-[12.5px] text-err">{t.view_bad_url()}</p>
	{/if}
</div>
