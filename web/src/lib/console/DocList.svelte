<script lang="ts">
	import PanelTop from '@lucide/svelte/icons/panel-top';
	import X from '@lucide/svelte/icons/x';
	import { t } from '#lib/i18n.svelte.js';
	import { con } from './store.svelte.js';

	// The saved pages (show_page) of a section, under its tabs.
	let { section }: { section: string } = $props();

	const docs = $derived(con.docsIn(section));
</script>

{#if docs.length}
	<div class="flex flex-col gap-0.5 px-1.5 pb-1.5" data-docs>
		{#each docs as d (d.id)}
			<div class="group/doc flex items-center rounded-md transition-colors {con.docOpen === d.id ? 'bg-sel text-foreground' : 'text-dim hover:bg-hover hover:text-foreground'}" data-doc-row={d.title}>
				<button class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 px-2 py-1 text-left text-[11.5px]" title={d.title} onclick={() => con.openDoc(d.id)} data-doc-open>
					<PanelTop class="size-3 flex-none" /><span class="truncate">{d.title}</span>
				</button>
				<button class="mr-1 flex size-5 flex-none cursor-pointer items-center justify-center rounded-md opacity-0 transition-all group-hover/doc:opacity-100 focus-visible:opacity-100 hover:bg-hover-2" title={t.doc_delete()} aria-label={t.doc_delete()} onclick={() => con.deleteDoc(d)} data-doc-del><X class="size-3.5" /></button>
			</div>
		{/each}
	</div>
{/if}
