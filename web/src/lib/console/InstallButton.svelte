<script lang="ts">
	import { t } from '#lib/i18n.svelte.js';
	import { btn } from './settings-ui.js';
	import { con, type AiCli } from './store.svelte.js';

	// Installs an AI CLI that is missing (settings and setup guide). The command is typed into a new
	// terminal tab; oninstall runs first, so that whatever covers the terminals gets out of the way.
	let { c, cmd, oninstall }: { c: AiCli | undefined; cmd: string; oninstall: () => void } = $props();
</script>

<span class="flex flex-none items-center gap-2" data-ai={cmd} data-missing>
	{#if c?.url && c?.install}<a class="text-link hover:underline" href={c.url} target="_blank" rel="noopener" title={t.website()}>↗</a>{/if}
	{#if c?.url && !c?.install}
		<!-- no install command (e.g. agy): the button opens the download page -->
		<a class="{btn} inline-flex items-center" href={c.url} target="_blank" rel="noopener" title={c.url} data-inst={cmd}>{c.needs === 'node' ? t.install_node() : t.install()} ↗</a>
	{:else if c?.install}
		<button
			type="button"
			class={btn}
			title={c.needs === 'node' ? `${t.needs_node()}\n${c.install}` : c.install}
			onclick={() => {
				oninstall();
				con.installCli(c);
			}}
			data-inst={cmd}>{c.needs === 'node' ? t.install_with_node() : t.install()}</button
		>
	{:else}
		<span class="text-[11px] text-dim">{t.not_found()}</span>
	{/if}
</span>
