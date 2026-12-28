<script lang="ts">
	// Settings row for phone access (mobile.js): switch, address, pairing code.
	import { onMount } from 'svelte';
	import { get, post } from '#lib/api.js';
	import { t } from '#lib/i18n.svelte.js';
	import { settings } from '#lib/settings.svelte.js';
	import { Switch } from '#lib/components/ui/switch/index.js';

	type Status = { on: boolean; port: number; error: string; devices: number; code: string; addresses: string[] };
	let st = $state<Status | null>(null);
	let port = $state('');

	function take(s: Status) {
		if (st?.port !== s.port) port = String(s.port);
		st = s;
	}
	const load = () => get<Status>('mobile').then(take, () => {});
	const act = (action: 'on' | 'off' | 'pair' | 'forget', p = +port) => post<Status>('mobileact', { action, port: p }).then(take, () => {});

	onMount(() => {
		load();
		// A code gets used on the phone, or runs out.
		const timer = setInterval(() => st?.code && load(), 2000);
		return () => clearInterval(timer);
	});

	const btn = 'h-7 rounded-lg border border-line-2/80 bg-secondary px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-hover-2';
</script>

{#if st}
	<div class="flex flex-col gap-2 px-3 py-2" data-phone>
		<div class="flex items-center gap-2.5">
			<span class="flex min-w-0 flex-1 flex-col text-[12.5px] text-foreground"
				>{t.phone_access()}<span class="mt-0.5 text-[11px] text-dim"
					>{#if !st.on}{t.phone_off()}{:else if st.addresses.length}{settings.env.remote ? t.phone_address() : t.phone_on()} <span class="font-mono select-text">{st.addresses[0]}</span>{:else}{t.phone_no_network()}{/if}{#if st.error}
						· <span class="text-err">{st.error}</span>{/if}</span
				></span
			>
			{#if !settings.env.remote}
			<input
				class="h-7 w-16 flex-none rounded-lg border border-line-2/80 bg-field px-2 text-right font-mono text-xs text-foreground tabular-nums outline-none focus:border-ring"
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
