<script lang="ts">
	import { ask } from '#lib/confirm.svelte.js';
	import Play from '@lucide/svelte/icons/play';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import { onMount } from 'svelte';
	import { get, post } from '#lib/api.js';
	import { AGENTS } from '#lib/agents.js';
	import { t } from '#lib/i18n.svelte.js';
	import { baseName } from './worktree-format.js';
	import { con } from './store.svelte.js';
	import AgentIcon from './AgentIcon.svelte';
	import PageHead from './PageHead.svelte';
	import BotDialog, { type Bot, type Skill } from './BotDialog.svelte';

	// Saved bots (bots.js on the server): start one as a tab, or edit it.
	let { onback }: { onback: () => void } = $props();
	let bots = $state<Bot[] | null>(null);
	let skills = $state<Skill[]>([]);
	let rights = $state<Record<string, string[]>>({});
	// Why a bot that starts on its own did not.
	let errors = $state<Record<string, string>>({});
	let open = $state<{ bot: Bot; mode: 'edit' | 'start' } | null>(null);
	let err = $state('');

	async function load() {
		try {
			const r = await get<{ bots: Bot[]; skills: Skill[]; rights: Record<string, string[]>; errors: Record<string, string> }>('bots');
			bots = r.bots;
			skills = r.skills;
			rights = r.rights;
			errors = r.errors || {};
		} catch (e) {
			bots = [];
			err = e instanceof Error ? e.message : String(e);
		}
	}
	onMount(load);

	const empty = (): Bot => ({ id: '', name: '', project: con.baseDir(), cli: 'claude', instruction: '', instructionPath: '', skillPaths: [], skills: [], rights: 'ask', worktree: false });

	/** A prepared run: opened as a new tab, which starts the bot's CLI. */
	function started(r: { cwd: string; shell: string; title: string; task: string }) {
		open = null;
		onback();
		con.uncollapse(con.pk(r.cwd));
		con.addTab(r.cwd, r.shell, { title: r.title, customTitle: true, kind: r.shell, task: r.task });
	}
	async function remove(bot: Bot) {
		if (!(await ask(t.bot_delete_confirm({ name: bot.name }), t.remove()))) return;
		await post('botdelete', { id: bot.id });
		open = null;
		await load();
	}
	const btn = 'flex size-7 flex-none items-center justify-center rounded-md text-dim transition-colors hover:bg-hover-2 hover:text-foreground';
</script>

<div class="flex min-h-0 flex-1 flex-col" data-page="bots">
	<PageHead title={t.bots()} {onback} />
	<div class="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto border-t border-line p-2.5">
		<button class="flex flex-none items-center justify-center gap-1.5 rounded-lg border border-line-2/80 bg-field py-1.5 text-[12px] font-medium text-dim transition-colors hover:bg-hover-2 hover:text-foreground" onclick={() => (open = { bot: empty(), mode: 'edit' })} data-bot-new>
			<Plus class="size-3.5" />{t.bot_new()}
		</button>
		{#if err}<div class="text-[12px] break-words text-err">{err}</div>{/if}
		{#if bots === null}
			<div class="p-4 text-center text-[12.5px] text-dim">{t.loading()}</div>
		{:else}
			{#each bots as b (b.id)}
				<div class="flex flex-none items-center gap-2.5 rounded-xl border border-line-2/60 bg-card/80 py-1.5 pr-1.5 pl-2.5" data-bot={b.name}>
					<AgentIcon kind={b.cli} />
					<div class="min-w-0 flex-1" title={b.project}>
						<div class="truncate text-xs font-medium text-foreground">{b.name}</div>
						<div class="mt-0.5 truncate text-[10.5px] text-dim">{AGENTS[b.cli as keyof typeof AGENTS]?.short || b.cli}{b.project ? ' · ' + baseName(b.project) : ''}{b.trigger ? ' · ' + (b.trigger.type === 'pr' ? t.bot_starts_pr() : b.trigger.time) : ''}</div>
						{#if errors[b.id]}<div class="mt-0.5 text-[10.5px] break-words text-err" data-bot-trigger-err>{errors[b.id]}</div>{/if}
					</div>
					<button class={btn} title={t.bot_edit()} aria-label={t.bot_edit()} onclick={() => (open = { bot: b, mode: 'edit' })} data-bot-edit><Pencil class="size-3.5" /></button>
					<button class={btn} title={t.bot_start()} aria-label={t.bot_start()} onclick={() => (open = { bot: b, mode: 'start' })} data-bot-start><Play class="size-3.5" /></button>
				</div>
			{:else}
				<div class="p-4 text-center text-[12.5px] text-dim-2">{t.bot_none()}</div>
			{/each}
		{/if}
	</div>
</div>

{#if open}
	{#key open}
		<BotDialog bot={open.bot} mode={open.mode} {skills} {rights} onclose={() => (open = null)} onstarted={started} ondelete={remove} onchanged={load} onsaved={() => ((open = null), load())} />
	{/key}
{/if}
