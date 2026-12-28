<script lang="ts">
	import { logIn } from '#lib/auth.js';
	import { t } from '#lib/i18n.svelte.js';
	import LoginCard from '#lib/LoginCard.svelte';

	let error = $state('');
	let busy = $state(false);

	async function enter() {
		busy = true;
		error = '';
		try {
			await logIn();
			// A full load: the settings come from the server now.
			// Only the pairing page asks to come back: no address from the link is followed.
			location.assign(new URLSearchParams(location.search).get('next') === '/pair' ? '/pair' : '/');
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			busy = false;
		}
	}
</script>

<LoginCard title={t.login_title()} {error}>
	<button class="h-9 w-full rounded-lg bg-blue text-sm font-medium text-white transition-colors hover:bg-blue-hover disabled:opacity-50" disabled={busy} onclick={enter} data-login>{t.login_passkey()}</button>
</LoginCard>
