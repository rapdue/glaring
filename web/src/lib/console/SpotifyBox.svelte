<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import MonitorSpeaker from '@lucide/svelte/icons/monitor-speaker';
	import Music from '@lucide/svelte/icons/music';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import SkipBack from '@lucide/svelte/icons/skip-back';
	import SkipForward from '@lucide/svelte/icons/skip-forward';
	import Volume2 from '@lucide/svelte/icons/volume-2';
	import { Popover } from 'bits-ui';
	import { t } from '#lib/i18n.svelte.js';
	import { choose, loadSpotify, spotify, spotifyAct } from './spotify.svelte.js';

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
					<Popover.Content class="relative z-50 w-[264px] max-w-[calc(100vw-16px)] overflow-hidden rounded-xl border border-line-2 bg-popover text-[12px] shadow-2xl shadow-black/60 outline-none" side="top" align="start" sideOffset={8} collisionPadding={8} data-spotify-more>
						<div class="flex items-center gap-3 p-3">
							{#if player?.image}
								<img class="size-14 flex-none rounded-lg shadow-lg shadow-black/40" src={player.image} alt="" />
							{:else}
								<span class="flex size-14 flex-none items-center justify-center rounded-lg bg-line-2 text-dim"><Music class="size-6" /></span>
							{/if}
							<div class="min-w-0 leading-snug">
								<div class="line-clamp-2 text-[13px] font-semibold text-foreground">{player?.title || t.spotify_idle()}</div>
								<div class="truncate text-dim">{player?.artist || 'Spotify'}</div>
							</div>
						</div>
						{#if player?.duration}
							<div class="px-3">
								<input class="slider" style:--p="{(position / player.duration) * 100}%" type="range" min="0" max={player.duration} value={position} aria-label={t.spotify_position()} onchange={(e) => spotifyAct('seek', Number(e.currentTarget.value))} />
								<div class="flex justify-between text-[10px] tabular-nums text-dim"><span>{time(position)}</span><span>{time(player.duration)}</span></div>
							</div>
						{/if}
						{#if player && player.volume !== null}
							<div class="flex items-center gap-2 px-3 pt-2 pb-3">
								<Volume2 class="size-3.5 flex-none text-dim" />
								<input class="slider" style:--p="{player.volume}%" type="range" min="0" max="100" value={player.volume} aria-label={t.spotify_volume()} oninput={(e) => choose('volume', Number(e.currentTarget.value))} onchange={(e) => spotifyAct('volume', Number(e.currentTarget.value))} />
								<span class="w-7 flex-none text-right text-[10px] tabular-nums text-dim">{player.volume}%</span>
							</div>
						{/if}
						<div class="border-t border-line p-1.5">
							<div class="px-1.5 py-1 text-[10px] font-semibold tracking-wider text-dim uppercase">{t.spotify_devices()}</div>
							{#each data.devices || [] as d (d.id)}
								{const active = $derived(d.id === player?.device)}
								<button class="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-hover-2 {active ? 'text-[#1db954]' : 'text-foreground'}" aria-pressed={active} onclick={() => spotifyAct('device', d.id)}>
									<MonitorSpeaker class="size-3.5 flex-none" />
									<span class="min-w-0 flex-1 truncate">{d.name}</span>
									{#if active}<Check class="size-3.5 flex-none" />{/if}
								</button>
							{:else}
								<div class="px-1.5 py-1 text-dim">{t.spotify_no_device()}</div>
							{/each}
							{#if error}<div class="px-1.5 py-1 text-err">{error}</div>{/if}
						</div>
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

<style>
	/* Thin tracks filled up to --p; the knob shows where the pointer is. */
	.slider {
		appearance: none;
		width: 100%;
		height: 16px;
		background: transparent;
		cursor: pointer;
	}
	.slider::-webkit-slider-runnable-track {
		height: 4px;
		border-radius: 2px;
		background: linear-gradient(to right, var(--fill, currentColor) var(--p), rgb(127 127 127 / 0.3) var(--p));
	}
	.slider::-webkit-slider-thumb {
		appearance: none;
		width: 10px;
		height: 10px;
		margin-top: -3px;
		border-radius: 50%;
		background: #fff;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.5);
		opacity: 0;
		transition: opacity 0.12s;
	}
	.slider:hover,
	.slider:focus-visible {
		--fill: #1db954;
	}
	.slider:hover::-webkit-slider-thumb,
	.slider:focus-visible::-webkit-slider-thumb {
		opacity: 1;
	}
	.slider::-moz-range-track {
		height: 4px;
		border-radius: 2px;
		background: rgb(127 127 127 / 0.3);
	}
	.slider::-moz-range-progress {
		height: 4px;
		border-radius: 2px;
		background: #1db954;
	}
	.slider::-moz-range-thumb {
		width: 10px;
		height: 10px;
		border: 0;
		border-radius: 50%;
		background: #fff;
	}
</style>
