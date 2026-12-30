<script lang="ts">
	import { DropdownMenu, Popover } from 'bits-ui';
	import Folder from '@lucide/svelte/icons/folder';
	import Check from '@lucide/svelte/icons/check';
	import Split from '@lucide/svelte/icons/git-fork';
	import Plus from '@lucide/svelte/icons/plus';
	import { isAgent } from '#lib/agents.js';
	import { get, post } from '#lib/api.js';
	import { t } from '#lib/i18n.svelte.js';
	import { LABEL_COLORS } from '#lib/labels.js';
	import { baseName } from '#lib/format.js';
	import { settings } from '#lib/settings.svelte.js';
	import { con } from './store.svelte.js';
	import { menu } from './menu.svelte.js';
	import AgentIcon from './AgentIcon.svelte';

	const m = $derived(menu.state);
	const dropOpen = $derived(m?.type === 'new' || m?.type === 'sort' || m?.type === 'handover' || m?.type === 'wt-list');
	const trees = $derived(m?.type === 'wt-list' ? con.ginfo[m.key]?.trees ?? [] : []);
	const shown = (dir: string) => con.secs.some((s) => con.pk(s) === con.pk(dir));
	const target = $derived(m?.type === 'new' ? m.cwd || con.baseDir() : '');
	const aiShells = $derived(con.shells.filter((s) => isAgent(s.id)));
	const SORTS = $derived([
		['fixed', t.sort_fixed()],
		['alpha', t.sort_alpha()],
		['done', t.sort_done()]
	]);
	const color = $derived(m?.type === 'color' ? con.colorOf(m.key) : '');
	$effect(() => {
		if (m?.type === 'new') con.loadShells();
	});

	let bots = $state<{ id: string; name: string; cli: string }[] | null>(null);
	$effect(() => {
		if (m?.type !== 'handover') return;
		bots = null;
		get<{ bots: NonNullable<typeof bots> }>('bots').then(
			(r) => (bots = r.bots),
			() => (bots = [])
		);
	});
	/** The bot takes over in the folder of the tab, in a tab of its own. */
	async function handOver(id: string) {
		const tab = m?.type === 'handover' ? con.tabs.find((x) => x.id === m.tab) : undefined;
		menu.close();
		if (!tab) return;
		try {
			const r = await post<{ cwd: string; shell: string; title: string; task: string }>('botstart', { id, folder: tab.dir, handover: true });
			con.addTab(r.cwd, r.shell, { title: r.title, customTitle: true, kind: r.shell, task: r.task });
		} catch (e) {
			alert(e instanceof Error ? e.message : String(e));
		}
	}
	function newTab(shell: string, resume = '', yolo = false) {
		const cwd = m?.type === 'new' ? m.cwd : '';
		menu.close();
		con.addTab(cwd, shell, { resume, yolo });
	}
	function openTree(dir: string) {
		if (m?.type !== 'wt-list') return;
		const key = m.key;
		menu.close();
		con.openWorktree(key, dir);
	}
	function newTree() {
		if (m?.type === 'wt-list') menu.state = { type: 'wt-new', key: m.key, cwd: m.cwd };
	}
	function setColor(c: string) {
		if (m?.type === 'color') con.setColor(m.key, c);
		menu.close();
	}
	const item = 'flex cursor-pointer items-center gap-[9px] rounded-lg px-2.5 py-1.5 text-[12.5px] text-foreground/90 transition-colors outline-none data-highlighted:bg-hover-2 data-highlighted:text-white';
	const heading = 'px-2.5 py-1 text-[10.5px] font-semibold tracking-wider text-dim uppercase';
	const content = 'z-50 min-w-[228px] rounded-xl border border-line-2 bg-popover/95 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-md outline-none';
</script>

<!-- Function bindings: with a plain `open` prop bits-ui keeps its own "closed" after picking an item,
     and the next clicks on + showed nothing. -->
<DropdownMenu.Root bind:open={() => dropOpen, (o) => !o && dropOpen && menu.close()}>
	<DropdownMenu.Portal>
		<DropdownMenu.Content class={content} customAnchor={m && dropOpen ? m.anchor : null} side="bottom" align="start" sideOffset={4} collisionPadding={8} data-menu={m?.type}>
			{#if m?.type === 'new'}
				<div class={heading} title={target}>
					{t.new_in()} <span class="ml-0.5 inline-flex items-center gap-1 font-mono tracking-normal text-[#bbb] normal-case"><Folder class="size-[11px]" />{baseName(target)}</span>
				</div>
				{#each con.shells as s (s.id)}
					<DropdownMenu.Item class={item} onSelect={() => newTab(s.id)} data-sh={s.id}>
						{#if isAgent(s.id)}<AgentIcon kind={s.id} size={20} />{:else}<span class="inline-flex size-5 flex-none items-center justify-center font-mono text-[11px] font-bold text-link">{s.icon}</span>{/if}
						<span>{s.name}</span>
					</DropdownMenu.Item>
					{#if s.id === 'copilot'}
						<DropdownMenu.Item class={item} onSelect={() => newTab(s.id, '', true)} data-yolo={s.id}>
							<AgentIcon kind={s.id} size={20} /><span>{s.name} (yolo)</span>
						</DropdownMenu.Item>
					{/if}
				{/each}
				{#if aiShells.length}
					<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-line-2" />
					<div class={heading}>{t.resume_last_session()}</div>
					{#each aiShells as s (s.id)}
						<DropdownMenu.Item class={item} onSelect={() => newTab(s.id, '__last__')} data-res={s.id}>
							<AgentIcon kind={s.id} size={20} /><span>{t.last_session({ name: s.name })}</span>
						</DropdownMenu.Item>
					{/each}
				{/if}
			{:else if m?.type === 'wt-list'}
				{#if trees.length}
					<div class={heading}>{t.worktrees_badge({ count: String(trees.length) })}</div>
					{#each trees as w (w.path)}
						<DropdownMenu.Item class={item} title={w.path} onSelect={() => openTree(w.path)} data-wt-item>
							<Split class="size-3.5 flex-none text-link" /><span class="max-w-[320px] truncate">{w.branch || baseName(w.path)}</span>
							{#if shown(w.path)}<Check class="ml-auto size-3.5 flex-none text-link" />{/if}
						</DropdownMenu.Item>
					{/each}
					<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-line-2" />
				{/if}
				<DropdownMenu.Item class={item} onSelect={newTree} data-wt-badge-new><Plus class="size-3.5 flex-none text-link" />{t.worktree_new()}</DropdownMenu.Item>
			{:else if m?.type === 'handover'}
				<div class={heading}>{t.hand_over()}</div>
				{#each bots || [] as b (b.id)}
					<DropdownMenu.Item class={item} onSelect={() => handOver(b.id)} data-hand={b.name}>
						<AgentIcon kind={b.cli} size={20} /><span>{b.name}</span>
					</DropdownMenu.Item>
				{:else}
					<div class="px-2.5 py-1.5 text-[12px] text-dim">{bots ? t.bot_none() : t.loading()}</div>
				{/each}
			{:else if m?.type === 'sort'}
				<div class={heading}>{t.sort_sections()}</div>
				{#each SORTS as [v, l] (v)}
					<DropdownMenu.Item class={item} onSelect={() => settings.set('secSort', v)} data-sort={v}>
						<span class="w-3.5 text-link">{#if v === con.sortMode}<Check class="size-3.5" />{/if}</span><span>{l}</span>
					</DropdownMenu.Item>
				{/each}
			{/if}
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>

<Popover.Root bind:open={() => m?.type === 'color', (o) => !o && menu.close()}>
	<Popover.Portal>
		<Popover.Content class="{content} !min-w-0" customAnchor={m?.type === 'color' ? m.anchor : null} side="bottom" align="end" sideOffset={4} collisionPadding={8} data-menu="color">
			<div class={heading}>{t.color()}</div>
			<div class="flex flex-wrap gap-2 px-2.5 pt-1.5 pb-2">
				{#each LABEL_COLORS as c (c)}
					<button class="size-5 cursor-pointer rounded-full ring-2 ring-offset-2 ring-offset-popover transition-transform hover:scale-110 {c === color ? 'ring-white' : 'ring-transparent'}" style:background={c} title={c} aria-label={c} onclick={() => setColor(c)} data-color={c}></button>
				{/each}
			</div>
			{#if color}
				<div class="mx-1.5 my-1 h-px bg-line-2"></div>
				<button class="{item} w-full" onclick={() => setColor('')} data-color-none>{t.remove_color()}</button>
			{/if}
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
