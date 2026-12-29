<script lang="ts">
	// Settings row for phone access (mobile.js): switch, address, pairing code.
	import { onMount } from 'svelte';
	import { get, post } from '#lib/api.js';
	import { t } from '#lib/i18n.svelte.js';
	import { settings } from '#lib/settings.svelte.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { btn, desc, field, lab } from './settings-ui.js';

	type Status = { on: boolean; port: number; error: string; devices: number; code: string; addresses: string[]; tunnel?: string };
	let st = $state<Status | null>(null);
	let port = $state('');

	function take(s: Status) {
		if (st?.port !== s.port) port = String(s.port);
		st = s;
	}
	const load = () => get<Status>('mobile').then(take, () => {});
	// The answer to a change does not carry the tunnel's address: read again.
	const act = (action: 'on' | 'off' | 'pair' | 'forget', p = +port) => post<Status>('mobileact', { action, port: p }).then(take, () => {}).then(load);

	onMount(() => {
		load();
		// A code gets used on the phone, or runs out.
		const timer = setInterval(() => st?.code && load(), 2000);
		return () => clearInterval(timer);
	});
</script>

{#if st}
	<div class="flex flex-col gap-2 px-4 py-3" data-phone>
		<div class="flex min-h-[36px] items-center gap-4">
			<span class={lab}
				>{t.phone_access()}<span class={desc}
					>{#if !st.on}{t.phone_off()}{:else if st.addresses.length}{settings.env.remote ? t.phone_address() : t.phone_on()} <span class="font-mono select-text">{st.addresses[0]}</span>{:else}{t.phone_no_network()}{/if}{#if st.error}
						· <span class="text-err">{st.error}</span>{/if}</span
				></span
			>
			{#if !settings.env.remote}
			<input
				class="{field} w-20 flex-none text-right font-mono tabular-nums"
				title={t.port()}
				bind:value={port}
				onchange={() => {
					const v = +port;
					if (v > 0 && v < 65536) act(st?.on ? 'on' : 'off', v);
					else port = String(st?.port);
				}}
				data-phone-port
			/>
			{/if}
			<Switch checked={st.on} onCheckedChange={(on) => act(on ? 'on' : 'off')} data-set="phone" />
		</div>
		{#if st.on}
			<span class="text-[11px] text-dim">{settings.env.remote ? t.phone_remote_warning() : t.phone_warning()}</span>
			{#if st.tunnel}
				<span class="text-[11px] text-dim" data-phone-tunnel>{t.phone_tunnel()} <span class="font-mono text-foreground select-text">{st.tunnel}</span>. {t.phone_remote_warning()}</span>
			{/if}
			<div class="flex flex-wrap items-center gap-2 text-[11px] text-dim">
				<button type="button" class={btn} onclick={() => act('pair')} data-phone-pair>{t.phone_pair()}</button>
				{#if st.code}
					<span>{t.phone_code()} <span class="font-mono text-base tracking-widest text-foreground select-text" data-phone-code>{st.code}</span></span>
				{/if}
			</div>
		{/if}
		{#if st.devices}
			<div class="flex items-center gap-2 text-[11px] text-dim">
				<span class="flex-1">{t.phone_devices({ count: st.devices })}</span>
				<button type="button" class={btn} onclick={() => act('forget')}>{t.phone_forget()}</button>
			</div>
		{/if}
	</div>
{/if}
