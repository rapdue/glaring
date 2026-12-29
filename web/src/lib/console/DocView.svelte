<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import { get } from '#lib/api.js';
	import { isAgent } from '#lib/agents.js';
	import { t } from '#lib/i18n.svelte.js';
	import { con, type DocMeta } from './store.svelte.js';
	import { docFrame } from './doc-frame.js';

	// A saved page of a section, built by an AI CLI (show_page).
	let { doc }: { doc: DocMeta } = $props();

	let frame = $state<HTMLIFrameElement>();
	let html = $state('');
	let offered = $state<{ tab: string } | null>(null);

	// Read anew when the page was replaced by one of the same title.
	$effect(() => {
		const { id, updated } = doc;
		if (!updated) return;
		get<{ html?: string }>('doc', { id: String(id) })
			.then((d) => (html = d.html ?? ''))
			.catch(() => {});
	});

	function onMessage(e: MessageEvent<{ glaring?: string; text?: unknown }>) {
		if (!frame || e.source !== frame.contentWindow || e.data?.glaring !== 'reply' || typeof e.data.text !== 'string') return;
		// Into an AI CLI of this section, the tab last shown first. Never into a plain shell.
		const tabs = con.tabs.filter((x) => con.pk(x.dir) === con.pk(doc.dir) && isAgent(x.kind));
		tabs.sort((a, b) => Number(b.id === con.act) - Number(a.id === con.act));
		const text = e.data.text;
		offered = { tab: tabs.find((x) => x.offer(text))?.title ?? '' };
	}
</script>

<svelte:window onmessage={onMessage} />

<div class="flex min-h-0 flex-1 flex-col" data-doc>
	<header class="flex flex-none items-center gap-2 border-b border-line px-3 py-1.5">
		<button class="flex-none rounded-md border border-line-2 bg-secondary px-2 py-1 text-[12.5px] font-medium text-foreground transition-colors hover:bg-hover-2" onclick={() => con.closeDoc()} data-doc-back><ArrowLeft class="mr-1 inline size-3.5" />{t.questions_back()}</button>
		<span class="truncate text-[12.5px] font-medium text-foreground">{doc.title}</span>
		{#if offered}<span class="ml-auto truncate text-[12px] {offered.tab ? 'text-link' : 'text-err'}" role="status" data-doc-offered={offered.tab ? 'ok' : 'no'}>{offered.tab ? t.doc_offered({ tab: offered.tab }) : t.doc_not_ready()}</span>{/if}
	</header>
	{#if html}
		{#key html}
			<iframe bind:this={frame} class="min-h-0 w-full flex-1 bg-white" title={doc.title} sandbox="allow-scripts" srcdoc={docFrame(html)}></iframe>
		{/key}
	{/if}
</div>
