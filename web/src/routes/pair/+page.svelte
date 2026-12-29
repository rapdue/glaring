<script lang="ts">
	// On the server, after the login: let another Glaring in by the code it shows.
	import { approvePairing } from '#lib/auth.js';
	import { t } from '#lib/i18n.svelte.js';
	import LoginCard from '#lib/LoginCard.svelte';

	let code = $state('');
	let name = $state('');
	let error = $state('');
	let busy = $state(false);

	async function approve(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			name = await approvePairing(code);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
		busy = false;
	}
</script>

<LoginCard title={t.pair_title()} {error}>
	{#if name}
		<p class="text-sm text-foreground" data-pair-done>{t.pair_done({ name })}</p>
	{:else}
		<form class="flex flex-col gap-2.5" onsubmit={approve}>
			<p class="text-xs text-dim">{t.pair_warning()}</p>
			<!-- svelte-ignore a11y_autofocus -->
			<input
				bind:value={code}
				class="h-10 rounded-lg border border-line-2/80 bg-field px-3 text-center font-mono text-lg tracking-widest text-foreground uppercase outline-none focus:border-ring"
				placeholder="XXXX-XXXX"
				aria-label={t.pair_code()}
				autocomplete="off"
				autofocus
				data-pair-code
			/>
			<button class="h-9 w-full rounded-lg bg-blue text-sm font-medium text-white transition-colors hover:bg-blue-hover disabled:opacity-50" disabled={busy || !code.trim()} data-pair-approve>{t.pair_approve()}</button>
		</form>
	{/if}
</LoginCard>
