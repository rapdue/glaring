<script lang="ts">
	// New worktree and open worktree of a section's repository.
	import { untrack } from 'svelte';
	import { get, post } from '#lib/api.js';
	import { t } from '#lib/i18n.svelte.js';
	import { baseName, fmtAge } from './worktree-format.js';
	import { con } from './store.svelte.js';
	import { menu } from './menu.svelte.js';

	type Checkout = { path: string; branch: string; main: boolean; missing: boolean; created?: number };

	const m = $derived(menu.state?.type === 'wt-new' || menu.state?.type === 'wt-open' ? menu.state : null);
	let trees = $state<Checkout[] | null>(null);
	let text = $state('');
	let sel = $state(0);
	let err = $state('');
	let busy = $state(false);

	$effect(() => {
		const open = m;
		untrack(() => {
			trees = null;
			text = err = '';
			sel = 0;
			busy = false;
			if (open)
				get<{ worktrees: Checkout[] }>('worktrees', { repo: open.cwd }).then(
					(r) => m === open && (trees = r.worktrees.filter((w) => !w.missing)),
					(e) => m === open && (err = e.message)
				);
		});
	});

	const main = $derived(trees?.find((w) => w.main));
	const repo = $derived(m ? con.grpNames[m.key] || baseName(main?.path || m.cwd) : '');
	const found = $derived((trees || []).filter((w) => (w.branch + ' ' + w.path).toLowerCase().includes(text.trim().toLowerCase())));
	const shown = (w: Checkout) => con.secs.some((s) => con.pk(s) === con.pk(w.path));

	function open(w: Checkout) {
		if (!m) return;
		if (w.main) con.uncollapse(m.key);
		else con.openWorktree(m.key, w.path);
		menu.close();
	}
	async function create() {
		const at = m;
		if (!at || busy || !text.trim()) return;
		busy = true;
		err = '';
		try {
			const r = await post<{ path: string }>('worktreeadd', { repo: at.cwd, branch: text });
			con.openWorktree(at.key, r.path, true);
			menu.close();
		} catch (e) {
			err = e instanceof Error ? e.message : String(e);
		}
		busy = false;
	}
	function onkey(e: KeyboardEvent) {
		if (!m) return;
		if (e.key === 'Escape') menu.close();
		else if (e.key === 'Enter') {
			if (m.type === 'wt-new') create();
			else if (found[sel]) open(found[sel]);
		} else if (m.type === 'wt-open' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
			const n = found.length;
			if (n) sel = (sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
			document.querySelectorAll('[data-wt-open]')[sel]?.scrollIntoView({ block: 'nearest' });
		} else return;
		e.preventDefault();
		e.stopPropagation();
	}
	const focus = (el: HTMLInputElement) => void setTimeout(() => el.focus());
</script>

<svelte:window onkeydowncapture={onkey} />

{#if m}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && menu.close()}>
		<div class="flex w-full flex-col rounded-xl border border-line-2 bg-popover p-4 shadow-2xl shadow-black/60 {m.type === 'wt-open' ? 'max-w-[560px]' : 'max-w-[460px]'}" role="dialog" aria-modal="true" aria-labelledby="wt-title" data-wt-dialog={m.type}>
			<div class="flex items-baseline gap-3">
				<h2 id="wt-title" class="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-foreground">{m.type === 'wt-new' ? t.worktree_new_of({ repo }) : t.worktree_open_of({ repo })}</h2>
				{#if m.type === 'wt-open' && trees}<span class="flex-none text-[11.5px] text-dim-2">{t.worktree_count({ count: String(trees.length) })}</span>{/if}
			</div>
			{#if m.type === 'wt-new' && main}
				<p class="mt-2 text-[13px] leading-relaxed break-words text-dim">{t.worktree_new_desc({ folder: main.path + '.worktrees' })}</p>
			{/if}
			{#key m}
				<input
					{@attach focus}
					class="mt-3 h-8 w-full flex-none rounded-lg border border-line-2 bg-field px-2.5 text-[13px] text-foreground outline-none placeholder:text-dim-2 focus:border-ring"
					placeholder={m.type === 'wt-new' ? t.worktree_branch() : t.worktree_filter()}
					bind:value={text}
					oninput={() => (sel = 0)}
					data-wt-input
				/>
			{/key}
			{#if m.type === 'wt-open'}
				<div class="mt-2 h-[300px] overflow-y-auto">
					{#each found as w, i (w.path)}
						<button class="block w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-left {i === sel ? 'bg-hover-2' : ''}" onpointermove={() => (sel = i)} onclick={() => open(w)} data-wt-open={w.branch}>
							<span class="flex items-baseline gap-3">
								<span class="min-w-0 flex-1 truncate text-[13px] text-foreground">{w.branch || baseName(w.path)}</span>
								{#if w.main}<span class="flex-none text-[11px] text-dim-2">{t.worktree_main()}</span>{/if}
								{#if shown(w)}<span class="flex-none text-[11px] text-link">{t.worktree_is_open()}</span>{/if}
								{#if w.created}<span class="flex-none text-[11px] text-dim-2">{fmtAge(w.created)}</span>{/if}
							</span>
							<span class="block truncate text-[12px] text-dim-2">{w.path}</span>
						</button>
					{:else}
						<div class="px-2.5 py-1.5 text-[12px] text-dim-2">{trees ? t.empty() : t.loading()}</div>
					{/each}
				</div>
			{/if}
			{#if err}<div class="mt-2 text-[12px] break-words text-err" data-wt-err>{err}</div>{/if}
			<div class="mt-3 text-right text-[11px] text-dim-2">{m.type === 'wt-new' ? t.worktree_new_keys() : t.worktree_open_keys()}</div>
		</div>
	</div>
{/if}
