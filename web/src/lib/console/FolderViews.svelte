<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { t } from '#lib/i18n.svelte.js';
	import { folderViews, setFolderViews, viewUrl, type FolderView } from './folder-views.js';
	import { btn, card, desc, field, head, lab, row } from './settings-ui.js';

	// Settings: the web pages shown as folder views.
	const views = $derived(folderViews());
	let name = $state('');
	let url = $state('');
	const valid = (u: string) => !!viewUrl(u, '/', location.origin);

	const change = (id: string, part: Partial<FolderView>) => setFolderViews(views.map((v) => (v.id === id ? { ...v, ...part } : v)));
	function add(e: SubmitEvent) {
		e.preventDefault();
		if (!name.trim() || !valid(url)) return;
		setFolderViews([...views, { id: Math.random().toString(36).slice(2, 10), name: name.trim(), url: url.trim() }]);
		name = url = '';
	}
</script>

<section data-folder-views>
	<div class={head}>{t.folder_views()}</div>
	<div class={card}>
		<div class={row}>
			<span class={lab}><span class={desc}>{t.folder_views_desc()}</span></span>
		</div>
		{#each views as v (v.id)}
			<div class={row} data-view-row={v.name}>
				<input class="{field} w-32 flex-none" value={v.name} aria-label={t.view_name()} onchange={(e) => e.currentTarget.value.trim() && change(v.id, { name: e.currentTarget.value.trim() })} />
				<input class="{field} min-w-0 flex-1 font-mono text-[11.5px] {valid(v.url) ? '' : '!border-err'}" value={v.url} aria-label={t.view_url()} onchange={(e) => change(v.id, { url: e.currentTarget.value.trim() })} />
				<button class={btn} title={t.view_remove()} aria-label={t.view_remove()} onclick={() => setFolderViews(views.filter((x) => x.id !== v.id))}><X class="size-3.5" /></button>
			</div>
		{/each}
		<form class={row} onsubmit={add}>
			<input class="{field} w-32 flex-none" bind:value={name} placeholder={t.view_name()} aria-label={t.view_name()} data-view-name />
			<input class="{field} min-w-0 flex-1 font-mono text-[11.5px]" bind:value={url} placeholder="http://localhost:8080/?cwd={'{folder}'}" aria-label={t.view_url()} data-view-url />
			<button class={btn} type="submit" disabled={!name.trim() || !valid(url)} data-view-add>{t.view_add()}</button>
		</form>
	</div>
</section>
