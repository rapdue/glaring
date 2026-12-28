<script lang="ts">
	// Right click on a section of a repository or on one of its worktrees.
	import { Popover } from 'bits-ui';
	import SquarePen from '@lucide/svelte/icons/square-pen';
	import GitBranch from '@lucide/svelte/icons/git-branch';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import FolderOpen from '@lucide/svelte/icons/folder-symlink';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import { LABEL_COLORS } from '#lib/labels.js';
	import { untrack } from 'svelte';
	import { t } from '#lib/i18n.svelte.js';
	import { con } from './store.svelte.js';
	import { menu } from './menu.svelte.js';
	import { revealPath } from './actions.js';

	const m = $derived(menu.state?.type === 'repo' || menu.state?.type === 'worktree' ? menu.state : null);
	let view = $state<'main' | 'color'>('main');
	let err = $state('');
	let busy = $state(false);
	let armed = $state(false);

	$effect(() => {
		const open = m;
		untrack(() => {
			view = 'main';
			armed = busy = false;
			err = '';
		});
	});

	function dialog(type: 'wt-new' | 'wt-open') {
		if (m) menu.state = { type, key: m.key, cwd: m.cwd };
	}
	async function run(action: () => Promise<unknown>) {
		busy = true;
		err = '';
		try {
			await action();
			menu.close();
		} catch (e) {
			err = e instanceof Error ? e.message : String(e);
			armed = false;
		}
		busy = false;
	}
	const color = $derived(m?.type === 'repo' ? con.colorOf(m.key) : '');
	function rename() {
		if (!m) return;
		const id = m.key;
		menu.close();
		// Once the menu is gone: while it is open it holds the focus, and leaving the name field saves it.
		setTimeout(() => (con.renaming = { kind: 'grp', id }), 50);
	}
	function setColor(c: string) {
		if (m) con.setColor(m.key, c);
		menu.close();
	}
	function close() {
		if (m) con.closeGroup(m.key);
		menu.close();
	}
	function remove() {
		const at = m;
		if (at?.type !== 'worktree') return;
		if (!armed) return void (armed = true);
		run(() => con.removeWorktree(at.key, at.cwd));
	}
	const item = 'flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-foreground/90 transition-colors outline-none hover:bg-hover-2 hover:text-white focus-visible:bg-hover-2 disabled:opacity-50';
	const icon = 'size-4 flex-none text-dim';
</script>

{#snippet back(label: string)}
	<button class="{item} !text-dim" onclick={() => (view = 'main')}><ChevronLeft class={icon} />{label}</button>
	<div class="mx-1.5 my-1 h-px bg-line-2"></div>
{/snippet}

<Popover.Root bind:open={() => !!m, (o) => !o && m && menu.close()}>
	<Popover.Portal>
		<!-- No focus back to the section on closing: it would end the renaming just started. -->
		<Popover.Content class="z-50 w-[240px] rounded-xl border border-line-2 bg-popover/95 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-md outline-none" customAnchor={m?.anchor ?? null} side="bottom" align="start" sideOffset={2} collisionPadding={8} onCloseAutoFocus={(e) => e.preventDefault()} data-menu={m?.type}>
			{#if m && view === 'main'}
				<button class={item} onclick={rename} data-menu-rename><SquarePen class={icon} />{t.menu_rename()}</button>
				{#if m.type === 'repo'}
					{#if m.git}
						<button class={item} onclick={() => dialog('wt-new')} data-wt-new><GitBranch class={icon} />{t.worktree_new()}</button>
						<button class={item} onclick={() => dialog('wt-open')} data-wt-open-menu><GitBranch class={icon} />{t.worktree_open()}</button>
					{/if}
					<button class={item} onclick={() => (view = 'color')} data-menu-color><CircleCheck class={icon} />{t.color()}<ChevronRight class="ml-auto size-3.5 text-dim" /></button>
				{:else}
					<button class={item} onclick={() => (revealPath(m.cwd), menu.close())} data-desktop><FolderOpen class={icon} />{t.open_in_explorer()}</button>
					<button class="{item} {armed ? '!text-err' : ''}" disabled={busy} onclick={remove} data-wt-remove><Trash2 class="{icon} {armed ? '!text-err' : ''}" />{armed ? t.worktree_remove_confirm() : t.worktree_remove()}</button>
				{/if}
				<div class="mx-1.5 my-1 h-px bg-line-2"></div>
				<button class={item} onclick={close} data-menu-close><X class={icon} />{t.close()}</button>
			{:else if m?.type === 'repo' && view === 'color'}
				{@render back(t.color())}
				<div class="flex flex-wrap gap-2 px-2.5 pt-1 pb-2">
					{#each LABEL_COLORS as c (c)}
						<button class="size-5 cursor-pointer rounded-full ring-2 ring-offset-2 ring-offset-popover transition-transform hover:scale-110 {c === color ? 'ring-white' : 'ring-transparent'}" style:background={c} title={c} aria-label={c} onclick={() => setColor(c)} data-color={c}></button>
					{/each}
				</div>
				{#if color}<button class={item} onclick={() => setColor('')}><X class={icon} />{t.remove_color()}</button>{/if}
			{/if}
			{#if err}<div class="px-2.5 py-1.5 text-[11.5px] break-words text-err" data-wt-err>{err}</div>{/if}
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
