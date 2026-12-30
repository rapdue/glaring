<script lang="ts">
	// Settings row for access through a Cloudflare Tunnel (tunnel.js): host name, token, switch, passkey.
	import { ask } from '#lib/confirm.svelte.js';
	import { onMount } from 'svelte';
	import { get, post } from '#lib/api.js';
	import { t } from '#lib/i18n.svelte.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { btn, desc, field, lab } from './settings-ui.js';

	type Status = {
		on: boolean;
		hostname: string;
		port: number;
		hasToken: boolean;
		running: boolean;
		connected: boolean;
		installed: boolean;
		error: string;
		passkeys: number;
		link?: string;
	};
	let st = $state<Status | null>(null);
	let hostname = $state('');
	let token = $state('');
	let link = $state('');
	let error = $state('');
	let copied = $state(false);

	function take(s: Status) {
		if (st?.hostname !== s.hostname) hostname = s.hostname;
		st = s;
	}
	const load = () => get<Status>('tunnel').then(take, () => {});
	async function act(body: Record<string, unknown>) {
		error = '';
		try {
			const r = await post<Status & { error?: string }>('tunnelact', body);
			// A refused entry answers with the error alone.
			if (r.hostname === undefined) error = r.error || '';
			else take(r);
			return r;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function copy() {
		try {
			await navigator.clipboard.writeText(link);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}
	async function revoke() {
		if (await act({ action: 'revoke' })) link = '';
	}

	onMount(() => {
		load();
		// Also while off: the button in the sidebar switches it on.
		const timer = setInterval(load, 3000);
		return () => clearInterval(timer);
	});
</script>

{#if st}
	<div class="flex flex-col gap-2 px-4 py-3" data-tunnel>
		<div class="flex min-h-[36px] items-center gap-4">
			<span class={lab}
				>{t.tunnel()}<span class={desc} data-tunnel-state
					>{#if !st.on}{t.tunnel_desc()}{:else if st.connected}{t.tunnel_connected()} <span class="font-mono select-text">https://{st.hostname}</span>{:else if !st.installed}{t.tunnel_missing()}{:else}{t.connecting()}{/if}{#if st.on && st.error}
						· <span class="text-err">{st.error}</span>{/if}</span
				></span
			>
			<Switch checked={st.on} disabled={!st.hostname || !st.hasToken} onCheckedChange={(on) => act({ action: on ? 'on' : 'off' })} data-set="tunnel" />
		</div>
		<input class="{field} w-full font-mono" placeholder={t.tunnel_hostname()} bind:value={hostname} onchange={() => act({ action: 'save', hostname })} data-tunnel-hostname />
		<input
			class="{field} w-full font-mono"
			type="password"
			autocomplete="off"
			placeholder={st.hasToken ? t.tunnel_token_saved() : t.tunnel_token()}
			bind:value={token}
			onchange={async () => {
				if (token && (await act({ action: 'save', token }))) token = '';
			}}
			data-tunnel-token
		/>
		<span class="text-[11px] text-dim">{t.tunnel_setup({ service: `http://localhost:${st.port}` })}</span>
		{#if st.hostname}
			<div class="flex flex-wrap items-center gap-2 text-[11px] text-dim">
				<button type="button" class={btn} onclick={async () => (link = (await act({ action: 'link' }))?.link || '')} data-tunnel-link>{t.tunnel_link()}</button>
				<span class="flex-1">{t.tunnel_passkeys({ count: st.passkeys })}</span>
				{#if st.passkeys}
					<button type="button" class={btn} onclick={async () => (await ask(t.tunnel_forget_confirm(), t.remove())) && act({ action: 'forget' })}>{t.tunnel_forget()}</button>
				{/if}
			</div>
		{/if}
		{#if link}
			<span class="text-[11px] text-dim">{t.tunnel_link_hint()} <span class="font-mono break-all text-foreground select-text" data-tunnel-url>{link}</span></span>
			<div class="flex flex-wrap gap-2">
				<button type="button" class={btn} onclick={copy} data-tunnel-copy>{copied ? t.copied() : t.copy()}</button>
				<button type="button" class={btn} onclick={revoke} data-tunnel-revoke>{t.tunnel_revoke()}</button>
			</div>
		{/if}
		{#if error}<span class="text-[11px] text-err" role="alert">{error}</span>{/if}
	</div>
{/if}
