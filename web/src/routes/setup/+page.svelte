<script lang="ts">
	import { onMount } from 'svelte';
	import { deviceName, registerPasskey, setupValid } from '#lib/auth.js';
	import { t } from '#lib/i18n.svelte.js';
	import LoginCard from '#lib/LoginCard.svelte';

	let token = '';
	let valid = $state<boolean | null>(null);
	let name = $state(deviceName(navigator.userAgent));
	let error = $state('');
	let busy = $state(false);

	onMount(async () => {
		// After the #, so that the token is in no log of a proxy.
		token = location.hash.slice(1);
		try {
			valid = !!token && (await setupValid(token));
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	});

	async function register(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			await registerPasskey(name.trim(), token);
			location.assign('/');
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
			busy = false;
		}
	}
</script>

<LoginCard title={t.setup_title()} {error}>
	{#if valid}
		<form onsubmit={register}>
			<label class="block text-xs text-foreground"
				>{t.passkey_name()}
				<input class="mt-1 h-9 w-full rounded-lg border border-line-2/80 bg-field px-2.5 text-sm outline-none focus:border-ring" bind:value={name} data-passkey-name />
			</label>
			<button class="mt-3 h-9 w-full rounded-lg bg-blue text-sm font-medium text-white transition-colors hover:bg-blue-hover disabled:opacity-50" disabled={busy} data-register>{t.setup_register()}</button>
		</form>
	{:else if valid === false}
		<p class="text-xs text-foreground" data-setup-invalid>{t.setup_invalid()}</p>
	{/if}
</LoginCard>
