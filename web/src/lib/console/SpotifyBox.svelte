<script lang="ts">
	import Music from '@lucide/svelte/icons/music';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import SkipBack from '@lucide/svelte/icons/skip-back';
	import SkipForward from '@lucide/svelte/icons/skip-forward';
	import Volume2 from '@lucide/svelte/icons/volume-2';
	import { Popover } from 'bits-ui';
	import { t } from '#lib/i18n.svelte.js';
	import { loadSpotify, spotify, spotifyAct } from './spotify.svelte.js';

	// Spotify above the usage, once it is connected in the settings.
	const data = $derived(spotify.data);
	const player = $derived(data?.player);
	const error = $derived(spotify.error || data?.error || '');
	/** Where the song is, counted on between two answers. */
	let position = $state(0);
	$effect(() => {
		position = player?.progress || 0;
		if (!player?.playing) return;
		const end = player.duration;
		const timer = setInterval(() => (position = Math.min(end, position + 1000)), 1000);
		return () => clearInterval(timer);
	});
	$effect(() => {
		loadSpotify();
		const timer = setInterval(() => !document.hidden && spotify.data?.loggedIn && loadSpotify(), 5000);
		return () => clearInterval(timer);
	});

	const time = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
	const btn = 'flex size-6 flex-none items-center justify-center rounded-md text-dim transition-colors hover:bg-hover-2 hover:text-foreground disabled:opacity-40';
</script>

<svelte:window onfocus={loadSpotify} />

{#if data?.loggedIn}
	<div class="flex-none border-t border-line bg-panel-2/60 px-1.5 py-1.5" data-spotify>
		<div class="flex items-center gap-0.5">
			<Popover.Root>
				<Popover.Trigger class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-hover-2 data-[state=open]:bg-hover-2" title={error || 'Spotify'} data-spotify-open>
					{#if player?.image}
						<img class="size-8 flex-none rounded" src={player.image} alt="" />
					{:else}
						<span class="flex size-8 flex-none items-center justify-center rounded bg-line-2 text-dim"><Music class="size-4" /></span>
					{/if}
					<span class="flex min-w-0 flex-col leading-tight">
						<span class="truncate text-[11.5px] text-foreground">{player?.title || t.spotify_idle()}</span>
						<span class="truncate text-[10.5px] {error ? 'text-err' : 'text-dim'}">{error || player?.artist || 'Spotify'}</span>
					</span>
				</Popover.Trigger>
				<Popover.Portal>
					<Popover.Content class="relative z-50 w-[280px] max-w-[calc(100vw-16px)] rounded-xl border border-line-2 bg-popover p-3 text-[12px] shadow-2xl shadow-black/60 outline-none" side="top" align="start" sideOffset={6} collisionPadding={8} data-spotify-more>
						{#if player?.duration}
							<input class="w-full accent-[#1db954]" type="range" min="0" max={player.duration} value={position} aria-label={t.spotify_position()} onchange={(e) => spotifyAct('seek', Number(e.currentTarget.value))} />
							<div class="flex justify-between text-[10.5px] tabular-nums text-dim"><span>{time(position)}</span><span>{time(player.duration)}</span></div>
						{/if}
						{#if player && player.volume !== null}
							<div class="mt-2 flex items-center gap-2">
								<Volume2 class="size-3.5 flex-none text-dim" />
								<input class="w-full accent-[#1db954]" type="range" min="0" max="100" value={player.volume} aria-label={t.spotify_volume()} onchange={(e) => spotifyAct('volume', Number(e.currentTarget.value))} />
							</div>
						{/if}
						<div class="mt-2 mb-1 text-[11px] text-dim">{t.spotify_devices()}</div>
						{#each data.devices || [] as d (d.id)}
							<button class="block w-full truncate rounded-md px-2 py-1 text-left transition-colors hover:bg-hover-2 {d.id === player?.device ? 'text-[#1db954]' : 'text-foreground'}" aria-pressed={d.id === player?.device} onclick={() => spotifyAct('device', d.id)}>{d.name}</button>
						{:else}
							<div class="px-2 py-1 text-dim">{t.spotify_no_device()}</div>
						{/each}
						{#if error}<div class="mt-2 text-err">{error}</div>{/if}
					</Popover.Content>
				</Popover.Portal>
			</Popover.Root>
			<button class={btn} title={t.spotify_previous()} aria-label={t.spotify_previous()} disabled={!player} onclick={() => spotifyAct('previous')}><SkipBack class="size-3.5" /></button>
			<button class={btn} title={player?.playing ? t.spotify_pause() : t.spotify_play()} aria-label={player?.playing ? t.spotify_pause() : t.spotify_play()} onclick={() => spotifyAct(player?.playing ? 'pause' : 'play')}>
				{#if player?.playing}<Pause class="size-4" />{:else}<Play class="size-4" />{/if}
			</button>
			<button class={btn} title={t.spotify_next()} aria-label={t.spotify_next()} disabled={!player} onclick={() => spotifyAct('next')}><SkipForward class="size-3.5" /></button>
		</div>
		{#if player?.duration}
			<div class="mx-1 mt-1 h-[2px] overflow-hidden rounded-full bg-line-2"><div class="h-full bg-[#1db954]" style:width="{(position / player.duration) * 100}%"></div></div>
		{/if}
	</div>
{/if}
