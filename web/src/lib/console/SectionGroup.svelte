<script lang="ts">
	import { untrack } from 'svelte';
	import Palette from '@lucide/svelte/icons/palette';
	import FileText from '@lucide/svelte/icons/file-text';
	import FolderOpen from '@lucide/svelte/icons/folder-symlink';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import Split from '@lucide/svelte/icons/git-fork';
	import { t } from '#lib/i18n.svelte.js';
	import { con, type Group } from './store.svelte.js';
	import { at, menu } from './menu.svelte.js';
	import InlineEdit from './InlineEdit.svelte';
	import Worktree from './Worktree.svelte';
	import TabCard from './TabCard.svelte';
	import DocList from './DocList.svelte';
	import AgentIcon from './AgentIcon.svelte';
	import SubagentList from './SubagentList.svelte';
	import { revealPath } from './actions.js';

	let { g }: { g: Group } = $props();
	const drag = con.drag;
	// A press on a header button must not drag the section: the slightest mouse movement would
	// start the drag and swallow the click.
	let onButton = $state(false);

	const color = $derived(con.colorOf(g.key));
	const col = $derived(con.collapsed.has(g.key));
	const work = $derived([g, ...g.kids].some((x) => x.list.some((tab) => tab.working)));
	const gi = $derived(con.ginfo[g.key]);
	// The repository's worktrees beside its main checkout, wherever they are; also those not shown here.
	const trees = $derived(gi?.trees ?? []);
	const treesTitle = $derived([t.worktrees_badge({ count: String(trees.length) }), ...trees.map((w) => (w.branch ? `${w.branch} · ${w.path}` : w.path))].join('\n'));
	// Folded up, a section shows its tabs (and those of its worktrees) as a row of logos.
	const tabs = $derived([g, ...g.kids].flatMap((x) => x.list));

	// Git info only for the sections one sees: asked on showing and then every 10 s.
	const cwd = $derived(g.cwd);
	const refresh = () => !document.hidden && con.fetchInfo(cwd);
	$effect(() => {
		const dir = cwd;
		untrack(() => con.fetchInfo(dir));
		const id = setInterval(refresh, 10_000);
		return () => clearInterval(id);
	});
	const pod = $derived(con.podman[g.key.replace(/[\\/]+$/, '')]);
	const renaming = $derived(con.renaming?.kind === 'grp' && con.renaming.id === g.key);
	const gitOn = $derived(!!con.gitRepo && con.pk(con.gitRepo) === g.key);
	// A port of this machine is enough as ":8445"; another host keeps its name.
	function shortUrl(u: string) {
		const m = /^(https?):\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::(\d+))?\/?$/.exec(u);
		return m ? `:${m[2] || (m[1] === 'https' ? 443 : 80)}` : u.replace(/^https?:\/\//, '').replace(/\/$/, '');
	}
	const ga = 'flex size-5 cursor-pointer items-center justify-center rounded-md text-dim transition-colors hover:bg-hover-2 hover:text-foreground';
	const gpi = 'flex size-4 flex-none cursor-pointer items-center justify-center rounded text-dim opacity-40 transition-all group-hover/path:opacity-100 hover:bg-hover-2 hover:text-foreground';
</script>

<svelte:document onvisibilitychange={refresh} />

<div
	class={[
		'grp flex-none overflow-hidden rounded-xl border transition-colors',
		{ lab: !!color, 'opacity-45': drag.key === g.key, 'border-amber-500/45': work && !color, 'border-line-2/85': !work && !color },
		drag.over === g.key && (drag.after ? 'border-b-2 border-b-link' : 'border-t-2 border-t-link')
	]}
	style:--lc={color || undefined}
	role="group"
	data-k={g.key}
	ondragover={(e) => {
		if (!drag.key || drag.key === g.key) return;
		e.preventDefault();
		const r = e.currentTarget.getBoundingClientRect();
		drag.over = g.key;
		drag.after = e.clientY >= r.top + r.height / 2;
	}}
	ondrop={(e) => {
		if (!drag.key || drag.key === g.key) return;
		e.preventDefault();
		con.moveSection(drag.key, g.key, drag.after);
		drag.key = drag.over = '';
	}}
>
	<div
		class="gh group/gh relative flex cursor-pointer items-center gap-1.5 px-2.5 py-2 transition-colors select-none"
		draggable={!renaming && !onButton}
		role="button"
		tabindex="-1"
		onpointerdown={(e) => (onButton = !!(e.target as Element).closest('button'))}
		ondragstart={(e) => {
			drag.key = g.key;
			e.dataTransfer!.effectAllowed = 'move';
			e.dataTransfer!.setData('text/plain', g.key);
		}}
		ondragend={() => (drag.key = drag.over = '')}
		onclick={() => con.toggleCollapse(g.key)}
		oncontextmenu={(e) => {
			if (renaming) return;
			e.preventDefault();
			menu.toggle({ type: 'repo', key: g.key, cwd: g.cwd, git: !!gi?.branch, anchor: at(e) });
		}}
		onkeydown={() => {}}
	>
		{#if col}<ChevronRight class="size-3.5 flex-none text-dim" />{:else}<ChevronDown class="size-3.5 flex-none text-dim" />{/if}
		{#if renaming}
			<InlineEdit value={con.grpNames[g.key] || g.name} onsave={(v) => con.renameGroup(g.key, v)} ondone={() => (con.renaming = null)} />
		{:else}
			<span
				class="min-w-0 flex-[0_1_auto] truncate text-[12.5px] font-semibold text-foreground/95"
				role="button"
				tabindex="-1"
				ondblclick={(e) => {
					e.stopPropagation();
					con.renaming = { kind: 'grp', id: g.key };
				}}
				data-gt>{con.grpNames[g.key] || g.name}</span
			>
		{/if}
		{#if gi?.branch}
			<button
				class="flex flex-none cursor-pointer items-center gap-0.5 rounded-full border border-line-2 bg-field/80 px-1.5 py-px font-mono text-[10px] text-dim tabular-nums transition-colors hover:border-link hover:text-link"
				title={trees.length ? treesTitle : t.worktree_new()}
				aria-label={trees.length ? treesTitle : t.worktree_new()}
				onclick={(e) => (e.stopPropagation(), menu.toggle({ type: 'wt-list', key: g.key, cwd: g.cwd, anchor: e.currentTarget }))}
				data-wt-badge><Split class="size-2.5" />{trees.length || '+'}</button
			>
		{/if}
		{#if g.page}<span class="max-w-[80px] flex-none truncate rounded-full border border-line-2 bg-field/80 px-1.5 py-px text-[10px] text-dim" title={t.on_page({ name: g.page })} data-on-page>{g.page}</span>{/if}
		{#if work}<span class="spin" title={t.session_running()}></span>{/if}
		<span class="flex-1"></span>
		<span class="absolute top-1/2 right-8 flex -translate-y-1/2 items-center gap-0.5 rounded-md bg-hover/95 pl-1.5 opacity-0 shadow-[-10px_0_12px_var(--color-hover)] transition-opacity group-hover/gh:opacity-100 focus-within:opacity-100">
			<button class={ga} title={t.set_color()} onclick={(e) => (e.stopPropagation(), menu.toggle({ type: 'color', key: g.key, anchor: e.currentTarget }))} data-color-edit><Palette class="size-3" /></button>
			<button class={ga} title={t.rename_section()} onclick={(e) => (e.stopPropagation(), (con.renaming = { kind: 'grp', id: g.key }))} data-ren-grp><Pencil class="size-3" /></button>
			<button class={ga} title={t.close_section()} onclick={(e) => (e.stopPropagation(), con.closeGroup(g.key))} data-close-grp><X class="size-3.5" /></button>
		</span>
		<button class="flex size-5 flex-none cursor-pointer items-center justify-center rounded-md text-dim opacity-60 transition-all group-hover/gh:opacity-100 focus-visible:opacity-100 hover:bg-blue/20 hover:text-link" title={t.new_tab_here()} onclick={(e) => (e.stopPropagation(), menu.toggle({ type: 'new', cwd: g.cwd, anchor: e.currentTarget }))} data-add><Plus class="size-3.5" /></button>
	</div>
	{#if col && tabs.length}
		<div class="flex flex-wrap items-center gap-1 px-2.5 pb-2" data-fold-icons>
			{#each tabs as tab (tab.id)}
				<button class="relative flex size-5 cursor-pointer items-center justify-center rounded transition-colors hover:bg-hover-2" title={tab.title} aria-label={tab.title} onclick={() => con.selectTab(tab.id)} data-fold-tab={tab.id}>
					<AgentIcon kind={tab.kind} size={14} plain muted />
					{#if tab.working || tab.attention || tab.unread}<span class="absolute -right-0.5 -bottom-0.5 size-[7px] rounded-full {tab.working ? 'animate-pulse bg-warn' : tab.attention ? (tab.attention.state === 'error' ? 'bg-err' : 'bg-warn') : 'bg-link'}"></span>{/if}
				</button>
			{/each}
		</div>
	{/if}
	{#if !col}
	<div class="group/path flex items-center gap-0.5 overflow-hidden px-2.5 pb-1 font-mono text-[10.5px] whitespace-nowrap text-dim-2">
		<button class="mr-auto min-w-0 cursor-pointer truncate text-left transition-colors hover:text-link hover:underline" title={t.show_files()} onclick={() => con.showFiles(g.cwd)} data-files>{g.cwd}</button>
		<button class={gpi} title={t.show_files()} onclick={() => con.showFiles(g.cwd)}><FileText class="size-3" /></button>
		<button class={gpi} title={t.open_in_explorer()} onclick={() => revealPath(g.cwd)} data-reveal><FolderOpen class="size-3" /></button>
	</div>
	{#if gi?.branch}
		<button
			class="gsub group/git mx-1 flex w-[calc(100%-0.5rem)] cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[11px] transition-colors {gitOn ? 'on bg-sel text-foreground' : 'text-dim hover:bg-hover hover:text-foreground'}"
			title={t.show_git()}
			onclick={() => con.showGit(g.cwd)}
			data-gv
		>
			<GitBranch class="br size-3 flex-none text-dim transition-colors" />
			<span class="br truncate">{gi.branch}</span>
			{#if gi.ins || gi.del}<span class="ml-auto rounded-full bg-field px-1.5 py-px font-mono text-[10.5px] whitespace-nowrap tabular-nums"><span class="text-ok">+{gi.ins}</span> <span class="text-err">-{gi.del}</span></span>{/if}
		</button>
	{/if}
	{/if}
	{#if !col && g.list.length}
		<div class="flex flex-col gap-0.5 pt-1 pb-1.5 [&_[data-id]]:rounded-none [&_[data-id]]:pl-1.5">
			{#each g.list as tab (tab.id)}<TabCard {tab} /><SubagentList {tab} />{/each}
		</div>
	{/if}
	{#if !col && g.kids.length}
		<div class="flex flex-col gap-0.5 px-1.5 pb-1.5">
			{#each g.kids as kid (kid.key)}<Worktree g={kid} />{/each}
		</div>
	{/if}
	{#if !col}
		<div class="[&_[data-doc-open]]:pl-2.5 [&_[data-doc-row]]:rounded-none [&_[data-docs]]:px-0"><DocList section={g.key} /></div>
	{/if}
	{#if !col && pod}
		<div class="mx-2.5 flex items-start gap-1.5 border-t border-line-2/80 py-1.5 text-[11px]" data-pod>
			<div class="flex flex-none items-center gap-1.5 {pod.running ? 'text-ok' : 'text-dim'}" title={pod.services.join('\n')}>
				<span class="size-[7px] flex-none rounded-full {pod.running ? 'bg-ok shadow-[0_0_6px_rgba(63,185,80,0.45)]' : 'bg-dim-2'}"></span>
				<span>{(pod.engines || []).join(' + ') || 'Podman'} {pod.running}/{pod.total}{pod.running ? '' : ` ${t.pod_stopped()}`}</span>
			</div>
			{#if pod.urls?.length}
				<div class="ml-auto flex min-w-0 flex-wrap justify-end gap-x-2 gap-y-0.5 font-mono text-[10.5px]" data-pod-urls>
					{#each pod.urls.slice(0, 3) as u (u)}
						<a class="max-w-full truncate text-link hover:underline" href={u} target="_blank" rel="noopener" title={u}>{shortUrl(u)}</a>
					{/each}
					{#if pod.urls.length > 3}<span class="text-dim" title={pod.urls.slice(3).join('\n')}>+{pod.urls.length - 3}</span>{/if}
				</div>
			{/if}
		</div>
	{/if}
</div>

<style>
	.grp {
		background: var(--card);
	}
	.grp.lab {
		background: color-mix(in srgb, var(--lc) 7%, var(--card));
		border-color: color-mix(in srgb, var(--lc) 35%, var(--color-line-2));
	}
	.gh:hover {
		background: var(--color-hover);
	}
	.grp.lab .gh:hover {
		background: color-mix(in srgb, var(--lc) 12%, var(--card));
	}
	.gsub:hover .br,
	.gsub.on .br {
		color: var(--color-link);
	}
</style>
