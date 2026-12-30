<script lang="ts">
	// A worktree of the section's repository, shown inside that section.
	import { untrack } from 'svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Split from '@lucide/svelte/icons/git-fork';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { t } from '#lib/i18n.svelte.js';
	import { con, type Group } from './store.svelte.js';
	import { at, menu } from './menu.svelte.js';
	import InlineEdit from './InlineEdit.svelte';
	import TabCard from './TabCard.svelte';
	import DocList from './DocList.svelte';
	import SubagentList from './SubagentList.svelte';

	let { g }: { g: Group } = $props();

	const col = $derived(con.collapsed.has(g.key));
	const gi = $derived(con.ginfo[g.key]);
	const name = $derived(con.grpNames[g.key] || gi?.branch || g.name);
	const cwd = $derived(g.cwd);
	const refresh = () => !document.hidden && con.fetchInfo(cwd);
	$effect(() => {
		const dir = cwd;
		untrack(() => con.fetchInfo(dir));
		const id = setInterval(refresh, 10_000);
		return () => clearInterval(id);
	});
	const gitOn = $derived(!!con.gitRepo && con.pk(con.gitRepo) === g.key);
	const ga = 'flex size-5 flex-none cursor-pointer items-center justify-center rounded-md text-dim transition-colors hover:bg-hover-2 hover:text-foreground';
</script>

<svelte:document onvisibilitychange={refresh} />

<!-- A box of its own inside the section, its tabs and pages in it. -->
<div class="mt-1 rounded-lg border border-line-2 bg-background p-0.5 [&_[data-docs]]:px-0 [&_[data-docs]]:pb-0" data-worktree={g.key}>
	<div
		class="group/wt flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 select-none hover:bg-hover"
		role="button"
		tabindex="-1"
		title={g.cwd}
		onclick={() => con.toggleCollapse(g.key)}
		oncontextmenu={(e) => {
			e.preventDefault();
			e.stopPropagation();
			menu.toggle({ type: 'worktree', key: g.key, cwd: g.cwd, anchor: at(e) });
		}}
		onkeydown={() => {}}
		data-wt-head
	>
		{#if col}<ChevronRight class="size-3 flex-none text-dim" />{:else}<ChevronDown class="size-3 flex-none text-dim" />{/if}
		<Split class="size-3 flex-none text-link" />
		{#if con.renaming?.kind === 'grp' && con.renaming.id === g.key}
			<InlineEdit value={name} onsave={(v) => con.renameGroup(g.key, v)} ondone={() => (con.renaming = null)} />
		{:else}
			<span class="min-w-0 truncate text-[12px] font-medium text-foreground/90">{name}</span>
		{/if}
		{#if g.list.some((x) => x.working)}<span class="spin" title={t.session_running()}></span>{/if}
		<span class="flex-1"></span>
		<button
			class="flex-none rounded-full px-1.5 py-px font-mono text-[10.5px] tabular-nums transition-colors {gitOn ? 'bg-sel' : 'bg-field hover:bg-hover-2'}"
			title={t.show_git()}
			onclick={(e) => (e.stopPropagation(), con.showGit(g.cwd))}
			data-gv
		>
			{#if gi?.ins || gi?.del}<span class="text-ok">+{gi.ins}</span> <span class="text-err">-{gi.del}</span>{:else}<span class="text-dim">git</span>{/if}
		</button>
		<button class={ga} title={t.new_tab_here()} onclick={(e) => (e.stopPropagation(), menu.toggle({ type: 'new', cwd: g.cwd, anchor: e.currentTarget }))} data-add><Plus class="size-3.5" /></button>
		<button class="{ga} opacity-0 group-hover/wt:opacity-100 focus-visible:opacity-100" title={t.close_section()} onclick={(e) => (e.stopPropagation(), con.closeGroup(g.key))} data-close-grp><X class="size-3.5" /></button>
	</div>
	{#if !col && g.list.length}
		<div class="flex flex-col gap-0.5 pt-0.5 pb-1">
			{#each g.list as tab (tab.id)}<TabCard {tab} /><SubagentList {tab} />{/each}
		</div>
	{/if}
	{#if !col}<DocList section={g.key} />{/if}
</div>
