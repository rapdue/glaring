<script lang="ts">
	import { t } from '#lib/i18n.svelte.js';
	import { con } from './store.svelte.js';

	// Version of an installed AI CLI in the settings, with an Update button when a newer version
	// is out. Where the newest one is not known, a button lets its updater check.
	let { cmd, name, onupdate }: { cmd: string; name: string; onupdate: () => void } = $props();
	const v = $derived(con.cliVersions?.find((c) => c.cmd === cmd));
</script>

{#if !v}
	<span class="text-[11px] text-ok" data-ai={cmd}>{t.installed()}</span>
{:else}
	<span class="flex flex-none items-center gap-1.5 text-[11px]" data-ai={cmd} data-outdated={v.outdated || undefined}>
		<span class={['font-mono tabular-nums', v.outdated ? 'text-dim' : 'text-ok']} title={v.latest && !v.outdated ? t.up_to_date() : ''}>{v.version || t.installed()}</span>
		{#if v.outdated || !v.latest}
			<button
				class="h-6 rounded-md border px-2 text-[11px] font-medium whitespace-nowrap transition-colors {v.outdated ? 'border-blue bg-blue text-white shadow-sm hover:bg-blue-hover' : 'border-line-2/80 bg-secondary text-dim hover:bg-hover-2 hover:text-foreground'}"
				title={t.update_tip({ cmd: v.update })}
				onclick={() => {
					onupdate();
					con.updateCli(v, name);
				}}
				data-update={cmd}>{v.outdated ? t.update_to({ version: v.latest }) : t.update_check()}</button
			>
		{/if}
	</span>
{/if}
