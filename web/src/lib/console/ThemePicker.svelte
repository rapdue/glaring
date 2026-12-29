<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { settings } from '#lib/settings.svelte.js';
	import { THEME_IDS, THEMES, resolveTheme } from '#lib/themes.js';

	// The themes as buttons; choosing one applies it right away. Columns follow the container.
	const cur = $derived(resolveTheme(settings.get('theme')));
</script>

<div class="mt-3 grid grid-cols-2 gap-2 @[900px]:grid-cols-3" data-theme-picker>
	{#each THEME_IDS as id (id)}
		<button
			type="button"
			class="flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs font-medium transition-colors {cur === id ? 'border-ring bg-sel/60 text-foreground' : 'border-line-2/80 bg-field/80 text-dim hover:bg-hover hover:text-foreground'}"
			aria-pressed={cur === id}
			onclick={() => settings.set('theme', id)}
			data-theme-opt={id}
		>
			<span class="flex flex-none overflow-hidden rounded-sm border border-white/10">
				<span class="h-3.5 w-2.5" style:background={THEMES[id].swatches[0]}></span>
				<span class="h-3.5 w-2.5" style:background={THEMES[id].swatches[1]}></span>
				<span class="h-3.5 w-2.5" style:background={THEMES[id].swatches[2]}></span>
			</span>
			<span class="min-w-0 flex-1 truncate">{THEMES[id].name}</span>
			{#if cur === id}<Check class="size-3.5 flex-none text-link" />{/if}
		</button>
	{/each}
</div>
