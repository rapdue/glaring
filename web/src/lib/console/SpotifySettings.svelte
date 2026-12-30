<script lang="ts">
	import { t } from '#lib/i18n.svelte.js';
	import { btn, card, desc, field, head, lab, row } from './settings-ui.js';
	import { loadSpotify, spotify, spotifyAct } from './spotify.svelte.js';

	// Settings: connect Spotify, with an app of the person's own.
	const data = $derived(spotify.data);
	/** The login page, also as a link: a browser may refuse to open it by itself. */
	let link = $state('');
	$effect(() => {
		loadSpotify();
		// The login ends in the browser: ask until it has arrived.
		const timer = setInterval(() => !spotify.data?.loggedIn && loadSpotify(), 3000);
		return () => clearInterval(timer);
	});
	async function login() {
		const answer = await spotifyAct('login');
		link = answer?.url || '';
		if (link) window.open(link, '_blank', 'noopener');
	}
</script>

{#if data}
	<section data-spotify-settings>
		<div class={head}>Spotify</div>
		<div class={card}>
			<div class={row}>
				<span class={lab}>
					<span class={desc}>{t.spotify_desc()}</span>
					<span class={desc}><a class="underline" href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener noreferrer">developer.spotify.com/dashboard</a> · Redirect URI: <code class="break-all text-foreground select-all" data-spotify-redirect>{data.redirect}</code></span>
				</span>
			</div>
			<div class={row}>
				<span class={lab}>Client ID</span>
				<input class="{field} w-[290px] max-w-full font-mono text-[11.5px]" value={data.clientId} aria-label="Client ID" onchange={(e) => spotifyAct('config', e.currentTarget.value.trim())} data-inp="spotifyClientId" />
			</div>
			<div class={row}>
				<span class={lab}>{data.loggedIn ? t.spotify_connected() : t.spotify_not_connected()}
					{#if link && !data.loggedIn}<span class={desc}><a class="underline" href={link} target="_blank" rel="noopener noreferrer">{t.spotify_open_login()}</a></span>{/if}
					{#if spotify.error || data.error}<span class="{desc} !text-err">{spotify.error || data.error}</span>{/if}
				</span>
				{#if data.loggedIn}
					<button class={btn} onclick={() => spotifyAct('logout')} data-spotify-logout>{t.spotify_disconnect()}</button>
				{:else}
					<button class={btn} disabled={!data.clientId} onclick={login} data-spotify-login>{t.spotify_connect()}</button>
				{/if}
			</div>
		</div>
	</section>
{/if}
