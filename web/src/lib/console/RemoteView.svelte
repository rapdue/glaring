<script lang="ts">
	// The paired server's page, over the whole window: the server's own UI, loaded through the proxy of
	// this Glaring (remote-link.js). It stays loaded while hidden, so its tabs can tell of news.
	import { untrack } from 'svelte';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Server from '@lucide/svelte/icons/server';
	import { t } from '#lib/i18n.svelte.js';
	import { con } from './store.svelte.js';
	import { remote, type FrameMessage } from './remote.svelte.js';

	const link = $derived(remote.link!);
	// The host name this window was opened with: then the proxy's cookie counts as the same site.
	const origin = $derived(`http://${location.hostname}:${link.port}`);
	let frame = $state<HTMLIFrameElement>();
	/** The server's UI has started in the frame. */
	let ready = false;
	let reloads = $state(0);
	let hidden = $state(document.hidden);
	const shown = $derived(remote.open && !hidden);

	const tell = (m: FrameMessage) => frame?.contentWindow?.postMessage(m, origin);

	// Derived, so that the effects run when the value changes, not with every state that is read.
	const reachable = $derived(link.reachable);
	const serverVersion = $derived(link.serverVersion);
	let loadedVersion = '';
	// The server came (back) while the frame shows only the proxy's error: load it again.
	$effect(() => {
		if (reachable) untrack(() => !ready && reloads++);
	});
	// The server was updated: its UI is a new one.
	$effect(() => {
		const v = serverVersion;
		if (!v) return;
		untrack(() => {
			if (loadedVersion && loadedVersion !== v) {
				ready = false;
				reloads++;
			}
			loadedVersion = v;
		});
	});
	$effect(() => {
		const v = shown;
		untrack(() => {
			tell({ hearth: 'shown', shown: v });
			if (v) frame?.focus();
		});
	});

	function onMessage(e: MessageEvent<FrameMessage>) {
		if (!frame || e.source !== frame.contentWindow || e.origin !== origin) return;
		const m = e.data;
		if (m?.hearth === 'ready') {
			ready = true;
			tell({ hearth: 'shown', shown });
		} else if (m?.hearth === 'state') {
			remote.unseen = Number(m.unseen) || 0;
			remote.working = !!m.working;
			remote.needs = !!m.needs;
		} else if (m?.hearth === 'notify' && con.notifyOn) {
			const n = new Notification(`${String(m.title)} · ${remote.host}`, { body: String(m.body) });
			n.onclick = () => {
				window.focus();
				remote.show(true);
				tell({ hearth: 'open', tab: String(m.tab) });
				n.close();
			};
		}
	}

	function update() {
		if (confirm(t.remote_update_confirm({ version: link.version }))) remote.act('update');
	}
	const btn = 'inline-flex h-7 flex-none items-center gap-1.5 rounded-md border border-line-2 bg-secondary px-2.5 text-[11.5px] font-medium text-foreground/90 transition-colors hover:bg-hover-2 disabled:opacity-50';
</script>

<svelte:window onmessage={onMessage} />
<svelte:document onvisibilitychange={() => (hidden = document.hidden)} />

<div class="fixed inset-0 z-40 flex flex-col bg-background {remote.open ? '' : 'invisible'}" data-remote-view>
	<header class="flex flex-none items-center gap-2 border-b border-line bg-panel px-2.5 py-1.5">
		<button class={btn} onclick={() => remote.show(false)} data-remote-back><ArrowLeft class="size-3.5" />{t.remote_back()}</button>
		<Server class="ml-1 size-3.5 flex-none text-dim" />
		<span class="truncate text-[12.5px] font-medium text-foreground">{remote.host}</span>
		{#if link.serverVersion}<span class="rounded bg-field px-1 py-px font-mono text-[10px] text-dim-2">v{link.serverVersion}</span>{/if}
		<div class="ml-auto flex min-w-0 items-center gap-2 text-[11.5px] text-warn">
			{#if link.update.state === 'running'}
				<span class="truncate" data-remote-updating>{t.remote_updating()}</span>
			{:else}
				{#if !link.reachable && link.serverVersion === ''}
					<span class="truncate text-dim">{t.connecting()}</span>
				{:else if !link.reachable}
					<span class="truncate" data-remote-down>{t.remote_unreachable()}</span>
				{:else if link.behind === 'server'}
					<span class="truncate" data-remote-behind>{t.remote_server_old({ version: link.version })}</span>
					<button class={btn} onclick={update} data-remote-update>{t.remote_update()}</button>
				{:else if link.behind === 'local'}
					<span class="truncate" data-remote-behind>{t.remote_local_old()}</span>
				{/if}
			{/if}
		</div>
	</header>
	{#if link.update.state === 'failed'}
		<pre class="max-h-40 flex-none overflow-auto border-b border-line bg-field px-3 py-2 text-[11px] whitespace-pre-wrap text-warn" data-remote-failed>{t.remote_update_failed()}
{link.update.log}</pre>
	{/if}
	{#key `${origin} ${link.key} ${reloads}`}
		<!-- No navigation of this window from inside: the server's page is not this Glaring. -->
		<iframe
			bind:this={frame}
			class="min-h-0 w-full flex-1 border-0"
			title={remote.host}
			src="{origin}/?k={link.key}"
			sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-modals allow-forms"
			allow="clipboard-read; clipboard-write"
		></iframe>
	{/key}
</div>
