<script lang="ts">
	import ConfirmDialog from '#lib/ConfirmDialog.svelte';
	import './layout.css';
	import { lang } from '#lib/i18n.svelte.js';
	import { settings } from '#lib/settings.svelte.js';
	import { resolveTheme } from '#lib/themes.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	$effect(() => {
		document.documentElement.lang = lang.current;
	});

	// Hides what needs a desktop on the server's machine (layout.css).
	$effect(() => {
		document.documentElement.toggleAttribute('data-remote', !!settings.env.remote);
	});

	$effect(() => {
		document.documentElement.dataset.theme = resolveTheme(settings.get('theme'));
	});
</script>

{@render children()}
<ConfirmDialog />
