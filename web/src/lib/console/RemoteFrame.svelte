<script lang="ts">
	// A paired server's page: the server's own UI, loaded through its proxy of this Glaring
	// (remote-link.js). It stays loaded while hidden, so its tabs can tell of news.
	import { untrack } from 'svelte';
	import { con } from './store.svelte.js';
	import { remote, type FrameMessage, type RemoteServer } from './remote.svelte.js';

	let { server }: { server: RemoteServer } = $props();

	// The host name this window was opened with: then the proxy's cookie counts as the same site.
	const origin = $derived(`http://${location.hostname}:${server.port}`);
	const host = $derived(remote.host(server));
	let frame = $state<HTMLIFrameElement>();
	/** The server's UI has started in the frame. */
	let ready = false;
	let reloads = $state(0);
	let hidden = $state(document.hidden);
	const shown = $derived(remote.current === server.id && !hidden);

	const tell = (m: FrameMessage) => frame?.contentWindow?.postMessage(m, origin);

	// Derived, so that the effects run when the value changes, not with every state that is read.
	const reachable = $derived(server.reachable);
	const serverVersion = $derived(server.serverVersion);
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
			remote.signals[server.id] = { unseen: Number(m.unseen) || 0, working: !!m.working, needs: !!m.needs };
		} else if (m?.hearth === 'notify' && con.notifyOn) {
			const n = new Notification(`${String(m.title)} · ${host}`, { body: String(m.body) });
			n.onclick = () => {
				window.focus();
				remote.show(server.id);
				tell({ hearth: 'open', tab: String(m.tab) });
				n.close();
			};
		}
	}
</script>

<svelte:window onmessage={onMessage} />
<svelte:document onvisibilitychange={() => (hidden = document.hidden)} />

<!-- Hidden only by 'invisible': 'visible' would show it through the hidden view around. -->
<div class="absolute inset-0 flex {remote.current === server.id ? '' : 'invisible'}" data-frame={server.id}>
	{#key `${origin} ${server.key} ${reloads}`}
		<!-- No navigation of this window from inside: the server's page is not this Glaring. -->
		<iframe
			bind:this={frame}
			class="min-h-0 w-full flex-1 border-0"
			title={host}
			src="{origin}/?k={server.key}"
			sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-modals allow-forms"
			allow="clipboard-read; clipboard-write"
		></iframe>
	{/key}
</div>
