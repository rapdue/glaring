<script lang="ts">
	// The Cloudflare Tunnel on and off from the sidebar, once it is set up in the settings.
	import { onMount } from 'svelte';
	import Cloud from '@lucide/svelte/icons/cloud';
	import CloudOff from '@lucide/svelte/icons/cloud-off';
	import { get, post } from '#lib/api.js';
	import { t } from '#lib/i18n.svelte.js';

	let { class: cls }: { class: string } = $props();

	type Status = { on: boolean; hostname: string; hasToken: boolean; connected: boolean; error: string };
	let st = $state<Status | null>(null);
	let busy = $state(false);

	const load = () => get<Status>('tunnel').then((s) => (st = s), () => {});
	async function toggle() {
		if (!st) return;
		busy = true;
		try {
			const r = await post<Status>('tunnelact', { action: st.on ? 'off' : 'on' });
			st = r;
		} catch (e) {
			alert((e as Error).message);
		} finally {
			busy = false;
		}
	}
	// The settings and other windows switch it too.
	onMount(() => {
		load();
		const timer = setInterval(load, 3000);
		return () => clearInterval(timer);
	});

	const title = $derived(!st?.on ? t.tunnel_quick_off() : st.connected ? t.tunnel_quick_on({ url: `https://${st.hostname}` }) : st.error || t.connecting());
</script>

{#if st?.hostname && st.hasToken}
	<button class="{cls} {!st.on ? '' : st.connected ? '!text-ok' : '!text-warn'}" {title} aria-label={title} aria-pressed={st.on} disabled={busy} onclick={toggle} data-nav="tunnel">
		{#if st.on}<Cloud class="size-4" />{:else}<CloudOff class="size-4" />{/if}
	</button>
{/if}
