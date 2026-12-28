<script lang="ts">
	// Settings of a remote server: who can log in, and who is logged in.
	import { onMount } from 'svelte';
	import { deviceName, devices, logOut, registerPasskey, removeDevice, type Devices } from '#lib/auth.js';
	import { lang, t } from '#lib/i18n.svelte.js';

	let list = $state<Devices | null>(null);
	let error = $state('');

	const card = 'divide-y divide-line overflow-hidden rounded-xl border border-line-2/70 bg-card/80';
	const row = 'flex min-h-[40px] items-center gap-2.5 px-3 py-2';
	const lab = 'flex min-w-0 flex-1 flex-col text-[12.5px] text-foreground';
	const head = 'px-1 pb-1.5 text-[10.5px] font-semibold tracking-wider text-dim uppercase';
	const btn = 'h-7 flex-none rounded-lg border border-line-2/80 bg-secondary px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-hover-2';
	const when = (ms: number) => new Date(ms).toLocaleString(lang.current, { dateStyle: 'medium', timeStyle: 'short' });

	async function run(action?: () => Promise<unknown>) {
		error = '';
		try {
			await action?.();
			list = await devices();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}
	onMount(() => run());

	async function leave() {
		await logOut().catch(() => {});
		location.assign('/login');
	}
</script>

<section data-devices>
	<div class={head}>{t.passkeys()}</div>
	{#if list?.paired}<p class="px-1 pb-1.5 text-[11px] text-dim">{t.remote_paired_devices()}</p>{/if}
	<div class={card} class:hidden={list?.paired}>
		{#each list?.passkeys || [] as p (p.id)}
			<div class={row} data-passkey>
				<span class={lab}>{p.name}<span class="text-[11px] text-dim">{t.last_used({ when: when(p.used) })}</span></span>
				<button class={btn} onclick={() => confirm(t.passkey_remove_confirm({ name: p.name })) && run(() => removeDevice({ passkey: p.id }))}>{t.remove()}</button>
			</div>
		{/each}
		<div class={row}>
			<span class={lab}>{t.passkey_add()}</span>
			<button class={btn} onclick={() => run(() => registerPasskey(deviceName(navigator.userAgent)))} data-add-passkey>{t.add()}</button>
		</div>
	</div>
</section>

<section>
	<div class={head}>{t.logged_in()}</div>
	<div class={card}>
		{#each list?.sessions || [] as s (s.id)}
			<div class={row} data-session>
				<span class={lab}>{s.paired ? s.label : deviceName(s.label)}<span class="text-[11px] text-dim">{s.current ? t.this_device() : t.last_used({ when: when(s.used) })}</span></span>
				{#if !s.current && !list?.paired}<button class={btn} onclick={() => run(() => removeDevice({ session: s.id }))}>{t.remove()}</button>{/if}
			</div>
		{/each}
		<div class={row}>
			<span class={lab}>{t.log_out()}</span>
			<button class={btn} onclick={leave} data-logout>{t.log_out()}</button>
		</div>
	</div>
	{#if error}<p class="px-1 pt-1.5 text-xs text-warn" role="alert">{error}</p>{/if}
</section>
