<script lang="ts">
	// Settings: pair this Glaring with a server, or remove the pairing.
	import { t } from '#lib/i18n.svelte.js';
	import { remote } from './remote.svelte.js';
	import { btn, desc, lab, row } from './settings-ui.js';

	const link = $derived(remote.link);
	let url = $state('');
	let error = $state('');
	let busy = $state(false);

	$effect(() => {
		if (!url && link?.url) url = link.url;
	});

	async function run(action: 'pair' | 'cancel' | 'forget') {
		error = '';
		busy = true;
		try {
			await remote.act(action, url);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
		busy = false;
	}
</script>

{#if link}
	<div class={row} data-linked>
		<span class={lab}
			>{t.remote_server()}<span class={desc}>{link.paired ? t.remote_paired({ host: remote.host }) : link.expired ? t.remote_expired() : t.remote_desc()}</span></span
		>
		{#if link.paired}
			<button class={btn} onclick={() => remote.show(true)} data-remote-show>{t.open()}</button>
			<button class={btn} disabled={busy} onclick={() => confirm(t.remote_forget_confirm({ host: remote.host })) && run('forget')} data-remote-forget>{t.remove()}</button>
		{:else if link.pairing}
			<div class="flex w-full flex-col gap-1.5">
				<span class="font-mono text-lg font-semibold tracking-widest text-foreground select-all" data-remote-code>{link.pairing.code}</span>
				<span class={desc}>{t.remote_enter_code()}</span>
				<div class="flex gap-2">
					<a class="{btn} inline-flex items-center" href={link.pairing.url} target="_blank" rel="noopener">{t.remote_open_pair()}</a>
					<button class={btn} onclick={() => run('cancel')}>{t.cancel()}</button>
				</div>
			</div>
		{:else}
			<form class="flex w-full gap-2" onsubmit={(e) => (e.preventDefault(), run('pair'))}>
				<input
					bind:value={url}
					class="h-7 min-w-0 flex-1 rounded-lg border border-line-2/80 bg-field px-2 text-xs text-foreground outline-none focus:border-ring"
					placeholder="https://glaring.example.ch"
					data-remote-url
				/>
				<button class={btn} disabled={busy || !url.trim()} data-remote-connect>{t.remote_connect()}</button>
			</form>
		{/if}
		{#if error || link.error}<p class="w-full text-xs text-warn" role="alert">{error || link.error}</p>{/if}
	</div>
{/if}
