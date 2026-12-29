<script lang="ts">
	// Settings row for access through a Cloudflare Tunnel (tunnel.js): host name, token, switch, passkey.
	import { onMount } from 'svelte';
	import { get, post } from '#lib/api.js';
	import { t } from '#lib/i18n.svelte.js';
	import { Switch } from '#lib/components/ui/switch/index.js';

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

	onMount(() => {
		load();
		const timer = setInterval(() => st?.on && load(), 3000);
		return () => clearInterval(timer);
	});

	const btn = 'h-7 rounded-lg border border-line-2/80 bg-secondary px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-hover-2';
	const field = 'h-7 w-full rounded-lg border border-line-2/80 bg-field px-2 font-mono text-xs text-foreground outline-none focus:border-ring';
</script>

{#if st}
	<div class="flex flex-col gap-2 px-3 py-2" data-tunnel>
		<div class="flex items-center gap-2.5">
			<span class="flex min-w-0 flex-1 flex-col text-[12.5px] text-foreground"
				>{t.tunnel()}<span class="mt-0.5 text-[11px] text-dim" data-tunnel-state
					>{#if !st.on}{t.tunnel_desc()}{:else if st.connected}{t.tunnel_connected()} <span class="font-mono select-text">https://{st.hostname}</span>{:else if !st.installed}{t.tunnel_missing()}{:else}{t.connecting()}{/if}{#if st.on && st.error}
						· <span class="text-err">{st.error}</span>{/if}</span
				></span
			>
			<Switch checked={st.on} disabled={!st.hostname || !st.hasToken} onCheckedChange={(on) => act({ action: on ? 'on' : 'off' })} data-set="tunnel" />
		</div>
		<input class={field} placeholder={t.tunnel_hostname()} bind:value={hostname} onchange={() => act({ action: 'save', hostname })} data-tunnel-hostname />
		<input
			class={field}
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
					<button type="button" class={btn} onclick={() => confirm(t.tunnel_forget_confirm()) && act({ action: 'forget' })}>{t.tunnel_forget()}</button>
				{/if}
			</div>
		{/if}
		{#if link}
			<span class="text-[11px] text-dim">{t.tunnel_link_hint()} <span class="font-mono break-all text-foreground select-text" data-tunnel-url>{link}</span></span>
		{/if}
		{#if error}<span class="text-[11px] text-err" role="alert">{error}</span>{/if}
	</div>
{/if}
