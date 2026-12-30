<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Clock from '@lucide/svelte/icons/clock';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import { get, post } from '#lib/api.js';
	import { isAgent } from '#lib/agents.js';
	import { t } from '#lib/i18n.svelte.js';
	import { settings } from '#lib/settings.svelte.js';
	import { resolveTheme } from '#lib/themes.js';
	import { con, type DocMeta } from './store.svelte.js';
	import { docFrame } from './doc-frame.js';
	import DocRefresh from './DocRefresh.svelte';

	// A saved page of a section, built by an AI CLI (show_page).
	let { doc }: { doc: DocMeta } = $props();

	let frame = $state<HTMLIFrameElement>();
	let html = $state('');
	let offered = $state<{ tab: string } | null>(null);

	let settingUp = $state(0); // id of the page whose refresh settings are open
	let failed = $state('');

	// Without a prompt there is nothing to run yet: ask for it.
	async function refresh() {
		failed = '';
		if (!doc.refresh.prompt) return void (settingUp = doc.id);
		try {
			await post('docrefresh', { id: doc.id });
			await con.loadDocs();
		} catch (e) {
			failed = (e as Error).message;
		}
	}

	// Read anew when the page was replaced by one of the same title.
	$effect(() => {
		const { id, updated } = doc;
		if (!updated) return;
		get<{ html?: string }>('doc', { id: String(id) })
			.then((d) => (html = d.html ?? ''))
			.catch(() => {});
	});

	// Built again when the theme changes.
	const framed = $derived.by(() => {
		// Set here too: the layout's own effect may run after this.
		document.documentElement.dataset.theme = resolveTheme(settings.get('theme'));
		const css = getComputedStyle(document.documentElement);
		return html && docFrame(html, (name) => css.getPropertyValue('--' + name).trim());
	});

	const btn = 'flex size-7 flex-none cursor-pointer items-center justify-center rounded-md text-dim transition-colors hover:bg-hover-2 hover:text-foreground';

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
		{#if failed}<span class="ml-auto truncate text-[12px] text-err" role="alert">{failed}</span>{/if}
		<span class="flex flex-none items-center gap-1 {offered || failed ? '' : 'ml-auto'}">
			{#if doc.refresh.pending}<span class="text-[12px] text-dim" role="status" data-doc-pending>{t.doc_refreshing()}</span>{/if}
			<button class={btn} title={t.doc_refresh()} aria-label={t.doc_refresh()} onclick={refresh} data-doc-refresh><RotateCw class="size-3.5" /></button>
			<button class="{btn} {doc.refresh.schedule ? 'text-link' : ''}" title={t.doc_refresh_setup()} aria-label={t.doc_refresh_setup()} aria-expanded={settingUp === doc.id} onclick={() => (settingUp = settingUp === doc.id ? 0 : doc.id)} data-doc-setup><Clock class="size-3.5" /></button>
		</span>
	</header>
	{#if settingUp === doc.id}
		{#key doc.id}<DocRefresh {doc} onclose={() => (settingUp = 0)} />{/key}
	{/if}
	{#if html}
		{#key framed}
			<iframe bind:this={frame} class="min-h-0 w-full flex-1 bg-background" title={doc.title} sandbox="allow-scripts" srcdoc={framed}></iframe>
		{/key}
	{/if}
</div>
