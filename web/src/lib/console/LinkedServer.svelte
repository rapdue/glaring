<script lang="ts">
	// Settings: the paired servers, and pairing one more.
	import { t } from '#lib/i18n.svelte.js';
	import { remote, type RemoteServer } from './remote.svelte.js';
	import { btn, desc, lab, row } from './settings-ui.js';

	const info = $derived(remote.state);
	let url = $state('');
	let error = $state('');
	let busy = $state(false);
	let input = $state<HTMLInputElement>();
	let form = $state<HTMLElement>();

	// Sent here by the machine switcher.
	$effect(() => {
		if (!remote.manage || !form) return;
		form.scrollIntoView({ block: 'nearest' });
		if (remote.manage === 'add') input?.focus();
		remote.manage = '';
	});

	async function run(action: 'pair' | 'cancel' | 'forget', arg: { url?: string; id?: string } = {}) {
		error = '';
		busy = true;
		try {
			await remote.act(action, arg);
			if (action === 'pair') url = '';
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
		busy = false;
	}
	function forget(s: RemoteServer) {
		if (confirm(t.remote_forget_confirm({ host: remote.host(s) }))) run('forget', { id: s.id });
	}
	function update(s: RemoteServer) {
		if (confirm(t.remote_update_confirm({ version: info!.version }))) remote.act('update', { id: s.id });
	}
</script>

{#if info}
	{#each info.servers as s (s.id)}
		<div class={row} data-linked data-server={s.id}>
			<span class={lab}
				>{remote.name(s)}<span class={desc}>{s.paired ? t.remote_paired({ host: remote.host(s) }) : t.remote_expired()}</span>
				{#if s.update.state === 'running'}<span class="{desc} !text-warn">{t.remote_updating()}</span>
				{:else if s.update.state === 'failed'}<span class="{desc} !text-warn" title={s.update.log}>{t.remote_update_failed()} {s.update.log.trim().split('\n').pop()}</span>
				{:else if s.behind}<span class="{desc} !text-warn">{s.behind === 'server' ? t.remote_server_old({ version: info.version }) : t.remote_local_old()}</span>{/if}
			</span>
			{#if s.paired}
				{#if s.behind === 'server'}<button class={btn} disabled={s.update.state === 'running'} onclick={() => update(s)}>{t.remote_update()}</button>{/if}
				<button class={btn} onclick={() => remote.show(s.id)} data-remote-show>{t.open()}</button>
			{:else}
				<button class={btn} disabled={busy || !!info.pairing} onclick={() => run('pair', { url: s.url })} data-remote-again>{t.remote_pair_again()}</button>
			{/if}
			<button class={btn} disabled={busy} onclick={() => forget(s)} data-remote-forget>{t.remove()}</button>
		</div>
	{/each}
	<div class={row} bind:this={form} data-link-add>
		<span class={lab}>{t.remote_server()}<span class={desc}>{t.remote_desc()}</span></span>
		{#if info.pairing}
			<div class="flex w-full flex-col gap-1.5">
				<span class="font-mono text-lg font-semibold tracking-widest text-foreground select-all" data-remote-code>{info.pairing.code}</span>
				<span class={desc}>{t.remote_enter_code()}</span>
				<div class="flex gap-2">
					<a class="{btn} inline-flex items-center" href={info.pairing.url} target="_blank" rel="noopener">{t.remote_open_pair()}</a>
					<button class={btn} onclick={() => run('cancel')}>{t.cancel()}</button>
				</div>
			</div>
		{:else}
			<form class="flex w-full gap-2" onsubmit={(e) => (e.preventDefault(), run('pair', { url }))}>
				<input
					bind:this={input}
					bind:value={url}
					class="h-7 min-w-0 flex-1 rounded-lg border border-line-2/80 bg-field px-2 text-xs text-foreground outline-none focus:border-ring"
					placeholder="https://glaring.example.ch"
					data-remote-url
				/>
				<button class={btn} disabled={busy || !url.trim()} data-remote-connect>{t.remote_connect()}</button>
			</form>
		{/if}
		{#if error || info.error}<p class="w-full text-xs text-warn" role="alert">{error || info.error}</p>{/if}
	</div>
{/if}
