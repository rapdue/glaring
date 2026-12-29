<script lang="ts">
	import type { Snippet } from 'svelte';
	import { t } from './i18n.svelte.js';
	import { settings } from './settings.svelte.js';

	let { title, error, children }: { title: string; error: string; children: Snippet } = $props();

	// Before the login the server tells no settings: the browser's language, unless one is saved here.
	if (!settings.get('lang') && navigator.language.startsWith('de')) settings.set('lang', 'de');
</script>

<svelte:head><title>Glaring · {title}</title></svelte:head>

<main class="flex min-h-dvh items-center justify-center p-4">
	<div class="w-full max-w-sm rounded-xl border border-line-2/70 bg-card/80 p-6">
		<h1 class="text-base font-semibold text-foreground">Glaring</h1>
		<p class="mt-0.5 mb-4 text-xs text-dim">{title}</p>
		{@render children()}
		{#if error}<p class="mt-3 text-xs text-warn" role="alert">{error}</p>{/if}
		<p class="mt-4 text-[11px] text-dim">{t.login_lost()}</p>
	</div>
</main>
