<script lang="ts">
	// Over the whole window while a paired server is shown: its page, and below it the bar with the
	// machine switcher, where it also is in the local sidebar.
	import { ask } from '#lib/confirm.svelte.js';
	import { t } from '#lib/i18n.svelte.js';
	import { settings } from '#lib/settings.svelte.js';
	import { remote } from './remote.svelte.js';
	import { sshStatus } from './ssh-status.js';
	import MachineSwitcher from './MachineSwitcher.svelte';
	import RemoteFrame from './RemoteFrame.svelte';

	let { onmanage }: { onmanage: (what: 'add' | 'ssh' | 'manage') => void } = $props();

	const server = $derived(remote.paired.find((s) => s.id === remote.current));
	const version = $derived(remote.state?.version || '');

	async function update() {
		if (server && (await ask(t.remote_update_confirm({ version })))) remote.act('update', { id: server.id });
	}
	// A server's page may focus its terminal while it is hidden (servers up to 2.0 do when they load):
	// the keys would go to a machine that is not seen. The element that had them gets them back.
	let last = document.activeElement as HTMLElement | null;
	function keepFocus() {
		setTimeout(() => {
			const frame = document.activeElement?.closest('[data-frame]');
			if (frame && frame.getAttribute('data-frame') !== remote.current) last?.focus();
		});
	}
	const btn = 'inline-flex h-7 flex-none items-center gap-1.5 rounded-md border border-line-2 bg-secondary px-2.5 text-[11.5px] font-medium text-foreground/90 transition-colors hover:bg-hover-2 disabled:opacity-50';
</script>

<svelte:window onblur={keepFocus} />
<svelte:document onfocusin={(e) => (last = e.target as HTMLElement)} />

<div class="fixed inset-0 z-40 flex flex-col bg-background {remote.open ? '' : 'invisible'}" data-remote-view>
	<div class="relative min-h-0 flex-1">
		{#each remote.paired.filter((s) => s.port) as s (s.id)}
			<RemoteFrame server={s} />
		{/each}
	</div>
	{#if server?.update.state === 'failed'}
		<pre class="max-h-40 flex-none overflow-auto border-t border-line bg-field px-3 py-2 text-[11px] whitespace-pre-wrap text-warn" data-remote-failed>{t.remote_update_failed()}
{server.update.log}</pre>
	{/if}
	<footer class="flex flex-none items-center gap-2 border-t border-line bg-panel pr-2.5">
		<div class="min-w-[190px] flex-none p-1.5" style:width={settings.get('consoleSideW') || '400px'}>
			<MachineSwitcher {onmanage} />
		</div>
		{#if server}
			{#if server.serverVersion}<span class="rounded bg-field px-1 py-px font-mono text-[10px] text-dim-2">v{server.serverVersion}</span>{/if}
			<div class="ml-auto flex min-w-0 items-center gap-2 text-[11.5px] text-warn">
				{#if server.update.state === 'running'}
					<span class="truncate" data-remote-updating>{t.remote_updating()}</span>
				{:else if server.ssh && server.ssh.state !== 'up' && server.ssh.state !== ''}
					<span class="truncate {server.ssh.state === 'error' ? '' : 'text-dim'}" title={server.ssh.detail} data-remote-ssh>{sshStatus(server.ssh)}</span>
					{#if server.ssh.error === 'root'}<button class={btn} onclick={() => remote.act('allowroot', { id: server.id })} data-remote-allowroot>{t.ssh_allow_root()}</button>
					{:else if server.ssh.state === 'error'}<button class={btn} onclick={() => remote.act('reconnect', { id: server.id })} data-remote-reconnect>{t.remote_reconnect()}</button>{/if}
				{:else if !server.reachable && server.serverVersion === ''}
					<span class="truncate text-dim">{t.connecting()}</span>
				{:else if !server.reachable}
					<span class="truncate" data-remote-down>{t.remote_unreachable()}</span>
				{:else if server.behind === 'server'}
					<span class="truncate" title={t.remote_server_old({ version })} data-remote-behind>{t.remote_server_old({ version })}</span>
					<button class={btn} onclick={update} data-remote-update>{t.remote_update()}</button>
				{:else if server.behind === 'local'}
					<span class="truncate" title={t.remote_local_old()} data-remote-behind>{t.remote_local_old()}</span>
				{/if}
			</div>
		{/if}
	</footer>
</div>
