<script lang="ts" module>
	export type Bot = {
		id: string;
		name: string;
		project: string;
		cli: string;
		instruction: string;
		instructionPath: string;
		skillPaths: string[];
		skills: string[];
		rights: string;
		worktree: boolean;
		trigger?: { type: string; time?: string; weekdays?: boolean } | null;
	};
	export type Skill = { name: string; text: string };
</script>

<script lang="ts">
	// Edit a bot, or start it.
	import { ask } from '#lib/confirm.svelte.js';
	import { untrack } from 'svelte';
	import { get, post } from '#lib/api.js';
	import { AGENTS } from '#lib/agents.js';
	import { t } from '#lib/i18n.svelte.js';
	import { con } from './store.svelte.js';

	type Run = { cwd: string; shell: string; title: string; task: string };
	let {
		bot,
		mode,
		skills,
		rights,
		onclose,
		onsaved,
		onchanged,
		onstarted,
		ondelete
	}: {
		bot: Bot;
		mode: 'edit' | 'start';
		skills: Skill[];
		rights: Record<string, string[]>;
		onclose: () => void;
		onsaved: () => void;
		onchanged: () => void;
		onstarted: (run: Run) => void;
		ondelete: (bot: Bot) => void;
	} = $props();

	// A copy: the list changes only once saved.
	const b = $state(untrack(() => ({ ...bot, skillPaths: undefined, skills: [...bot.skills] })));
	let paths = $state(untrack(() => bot.skillPaths.join('\n')));
	let folder = $state(untrack(() => bot.project || con.baseDir()));
	let note = $state('');
	let pr = $state('');
	let starts = $state(untrack(() => bot.trigger?.type || ''));
	let time = $state(untrack(() => bot.trigger?.time || '08:00'));
	let weekdays = $state(untrack(() => bot.trigger?.weekdays ?? true));
	const TEMPLATES = [
		{ id: 'review', name: () => t.bot_tpl_review(), text: () => t.bot_tpl_review_text(), rights: 'read', starts: '' },
		{ id: 'pr', name: () => t.bot_tpl_pr(), text: () => t.bot_tpl_pr_text(), rights: 'read', starts: 'pr' },
		{ id: 'daily', name: () => t.bot_tpl_daily(), text: () => t.bot_tpl_daily_text(), rights: 'ask', starts: 'daily' }
	];
	function useTemplate(id: string) {
		const tpl = TEMPLATES.find((x) => x.id === id);
		if (!tpl) return;
		b.name = tpl.name();
		b.instruction = tpl.text();
		b.rights = tpl.rights;
		starts = tpl.starts;
	}
	let skill = $state<Skill | null>(null);
	let found = $state<{ skills: string[]; agents: string[] }>({ skills: [], agents: [] });
	let err = $state('');
	let busy = $state(false);

	const allowed = $derived(rights[b.cli] || ['ask']);
	$effect(() => {
		if (!allowed.includes(b.rights)) b.rights = 'ask';
	});
	// Text of others: a pull request is only read.
	$effect(() => {
		if (starts === 'pr' && allowed.includes('read')) b.rights = 'read';
	});
	const rightName = (r: string) => (r === 'read' ? t.bot_rights_read() : r === 'full' ? t.bot_rights_full() : t.bot_rights_ask());
	const pathList = () => paths.split('\n').map((p) => p.trim()).filter(Boolean);

	// What the project brings along, once the typing in its field pauses.
	$effect(() => {
		const dir = b.project.trim();
		if (mode !== 'edit') return;
		const timer = setTimeout(
			() =>
				get<typeof found>('botfiles', { dir }).then(
					(r) => dir === b.project.trim() && (found = r),
					() => {}
				),
			300
		);
		return () => clearTimeout(timer);
	});

	async function run(fn: () => Promise<unknown>) {
		if (busy) return;
		busy = true;
		err = '';
		try {
			await fn();
		} catch (e) {
			err = e instanceof Error ? e.message : String(e);
		}
		busy = false;
	}
	const save = () =>
		run(async () => {
			await post('botsave', { bot: { ...b, skillPaths: pathList(), trigger: starts ? { type: starts, time, weekdays } : null } });
			onsaved();
		});
	const start = () => run(async () => onstarted(await post<Run>('botstart', { id: bot.id, folder, note, pr: Number(pr) || 0 })));
	const saveSkill = () =>
		run(async () => {
			if (!skill) return;
			const name = skill.name.trim();
			await post('skillsave', { name, text: skill.text });
			if (!b.skills.includes(name)) b.skills.push(name);
			skill = null;
			onchanged();
		});
	const removeSkill = (name: string) =>
		run(async () => {
			if (!(await ask(t.bot_skill_delete_confirm({ name }), t.remove()))) return;
			await post('skilldelete', { name });
			b.skills = b.skills.filter((n) => n !== name);
			skill = null;
			onchanged();
		});

	function onkey(e: KeyboardEvent) {
		if (e.key !== 'Escape') return;
		e.preventDefault();
		e.stopPropagation();
		onclose();
	}
	const field = 'mt-1 w-full rounded-lg border border-line-2 bg-field px-2.5 py-1.5 text-[13px] text-foreground outline-none placeholder:text-dim-2 focus:border-ring';
	const label = 'mt-3 block text-[11.5px] font-medium text-dim';
	const chip = 'cursor-pointer rounded-full border border-line-2/70 bg-field px-2.5 py-0.5 font-mono text-[11px] text-dim transition-colors hover:bg-hover hover:text-foreground';
	const button = 'inline-flex h-8 items-center rounded-lg border border-line-2 bg-secondary px-3 text-[12px] font-medium text-foreground transition-colors hover:bg-hover-2 disabled:opacity-50';
	const primary = 'inline-flex h-8 items-center rounded-lg bg-blue px-3 text-[12px] font-medium text-white transition-colors hover:bg-blue-hover disabled:opacity-50';
</script>

<svelte:window onkeydowncapture={onkey} />

<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && onclose()}>
	<div class="flex max-h-full w-full max-w-[560px] flex-col rounded-xl border border-line-2 bg-popover shadow-2xl shadow-black/60" role="dialog" aria-modal="true" aria-labelledby="bot-title" data-bot-dialog={mode}>
		<h2 id="bot-title" class="flex-none px-4 pt-4 text-[13.5px] font-semibold text-foreground">{mode === 'start' ? t.bot_start_of({ name: bot.name }) : bot.id ? t.bot_edit() : t.bot_new()}</h2>
		<div class="min-h-0 overflow-y-auto px-4 pb-1">
			{#if mode === 'start'}
				{#if !bot.project}
					<label class={label}>{t.bot_folder()}<input class={field} bind:value={folder} data-bot-folder /></label>
				{/if}
				{#if bot.trigger?.type === 'pr'}
					<label class={label}>{t.bot_pr_number()}<input class={field} bind:value={pr} inputmode="numeric" data-bot-pr /></label>
				{/if}
				<label class={label}>{t.bot_note()}<textarea class="{field} h-24" bind:value={note} data-bot-note></textarea></label>
			{:else}
				{#if !bot.id}
					<label class={label}
						>{t.bot_template()}<select class={field} onchange={(e) => useTemplate(e.currentTarget.value)} data-bot-template>
							<option value="">{t.bot_template_none()}</option>
							{#each TEMPLATES as tpl (tpl.id)}<option value={tpl.id}>{tpl.name()}</option>{/each}
						</select></label
					>
				{/if}
				<label class={label}>{t.bot_name()}<input class={field} bind:value={b.name} data-bot-name /></label>
				<label class={label}>{t.bot_project()}<input class={field} bind:value={b.project} data-bot-project /></label>
				<div class="flex gap-3">
					<label class="{label} flex-1"
						>{t.bot_cli()}<select class={field} bind:value={b.cli} data-bot-cli>
							{#each Object.keys(rights) as cli (cli)}<option value={cli}>{AGENTS[cli as keyof typeof AGENTS]?.short || cli}</option>{/each}
						</select></label
					>
					<label class="{label} flex-1"
						>{t.bot_rights()}<select class={field} bind:value={b.rights} data-bot-rights>
							{#each allowed as r (r)}<option value={r}>{rightName(r)}</option>{/each}
						</select></label
					>
				</div>
				{#if b.rights === 'read'}<p class="mt-1 text-[11.5px] text-dim-2">{t.bot_read_note()}</p>{/if}
				<label class="mt-3 flex cursor-pointer items-center gap-2 text-[12.5px] text-foreground"><input type="checkbox" bind:checked={b.worktree} data-bot-worktree />{t.bot_worktree()}</label>

				<label class={label}
					>{t.bot_starts()}<select class={field} bind:value={starts} data-bot-starts>
						<option value="">{t.bot_starts_manual()}</option>
						<option value="daily">{t.bot_starts_daily()}</option>
						<option value="pr">{t.bot_starts_pr()}</option>
					</select></label
				>
				{#if starts === 'daily'}
					<div class="mt-2 flex items-center gap-3">
						<input type="time" class="{field} !mt-0 !w-32" bind:value={time} aria-label={t.bot_time()} data-bot-time />
						<label class="flex cursor-pointer items-center gap-2 text-[12.5px] text-foreground"><input type="checkbox" bind:checked={weekdays} />{t.bot_weekdays()}</label>
					</div>
				{/if}
				{#if starts}<p class="mt-1 text-[11.5px] text-dim-2">{starts === 'pr' ? t.bot_pr_note() : t.bot_daily_note()}</p>{/if}

				<label class={label}>{t.bot_instruction()}<textarea class="{field} h-28" bind:value={b.instruction} data-bot-instruction></textarea></label>
				<label class={label}>{t.bot_instruction_path()}<input class={field} bind:value={b.instructionPath} placeholder=".claude/agents/reviewer.md" data-bot-instruction-path /></label>
				<label class={label}>{t.bot_skill_paths()}<textarea class="{field} h-16 font-mono text-[12px]" bind:value={paths} data-bot-skill-paths></textarea></label>

				{#if found.skills.length || found.agents.length}
					<div class={label}>{t.bot_found()}</div>
					<div class="mt-1 flex flex-wrap gap-1">
						{#each found.agents as p (p)}<button class={chip} onclick={() => (b.instructionPath = p)}>{p}</button>{/each}
						{#each found.skills as p (p)}<button class={chip} onclick={() => !pathList().includes(p) && (paths = [...pathList(), p].join('\n'))}>{p}</button>{/each}
					</div>
				{/if}

				<div class={label}>{t.bot_own_skills()}</div>
				<div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
					{#each skills as s (s.name)}
						<span class="flex items-center gap-1.5 text-[12.5px] text-foreground">
							<label class="flex cursor-pointer items-center gap-1.5"><input type="checkbox" value={s.name} bind:group={b.skills} />{s.name}</label>
							<button class="text-[11px] text-link hover:underline" onclick={() => (skill = { ...s })}>✎</button>
						</span>
					{/each}
					<button class={chip} onclick={() => (skill = { name: '', text: '' })} data-bot-skill-new>+ {t.bot_skill_new()}</button>
				</div>
				{#if skill}
					<div class="mt-2 rounded-lg border border-line-2/70 p-2">
						<input class={field} bind:value={skill.name} placeholder={t.bot_skill_name()} readonly={skills.some((s) => s.name === skill?.name)} data-bot-skill-name />
						<textarea class="{field} h-28" bind:value={skill.text} placeholder={t.bot_skill_text()} data-bot-skill-text></textarea>
						<div class="mt-1.5 flex justify-end gap-2">
							{#if skills.some((s) => s.name === skill?.name)}<button class={button} onclick={() => skill && removeSkill(skill.name)}>{t.bot_delete()}</button>{/if}
							<button class={button} disabled={busy} onclick={saveSkill} data-bot-skill-save>{t.bot_skill_save()}</button>
						</div>
					</div>
				{/if}
			{/if}
		</div>
		<div class="flex-none px-4 pt-2 pb-4">
			{#if err}<div class="mb-2 text-[12px] break-words text-err" data-bot-err>{err}</div>{/if}
			<div class="flex justify-end gap-2">
				{#if mode === 'edit' && bot.id}<button class="{button} mr-auto" onclick={() => ondelete(bot)}>{t.bot_delete()}</button>{/if}
				<button class={button} onclick={onclose}>{t.close()}</button>
				{#if mode === 'start'}
					<button class={primary} disabled={busy} onclick={start} data-bot-go>{t.bot_start()}</button>
				{:else}
					<button class={primary} disabled={busy} onclick={save} data-bot-save>{t.bot_save()}</button>
				{/if}
			</div>
		</div>
	</div>
</div>
