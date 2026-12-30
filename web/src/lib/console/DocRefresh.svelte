<script lang="ts">
	import { untrack } from 'svelte';
	import { post } from '#lib/api.js';
	import { isAgent } from '#lib/agents.js';
	import { t } from '#lib/i18n.svelte.js';
	import { con, type DocMeta, type DocSchedule } from './store.svelte.js';

	// How a saved page is built again: the prompt, the CLI that runs it, and when.
	let { doc, onclose }: { doc: DocMeta; onclose: () => void } = $props();

	const CLIS = [['claude', 'Claude Code'], ['codex', 'Codex'], ['copilot', 'GitHub Copilot'], ['opencode', 'OpenCode'], ['agy', 'Antigravity']];
	const EVERY = [15, 30, 60, 240, 720];

	// What is typed stays while the page is updated behind it.
	const r = untrack(() => doc.refresh);
	const used = untrack(() => con.tabs.find((x) => con.pk(x.dir) === con.pk(doc.dir) && isAgent(x.kind))?.kind);
	let prompt = $state(r.prompt ?? '');
	let cli = $state(r.cli ?? used ?? 'claude');
	let yolo = $state(!!r.yolo);
	let when = $state(r.schedule?.type === 'daily' ? 'daily' : String(r.schedule?.minutes ?? ''));
	let time = $state(r.schedule?.type === 'daily' ? r.schedule.time : '08:00');
	let error = $state('');

	const label = (m: number) => (m < 60 ? t.doc_schedule_minutes({ count: m }) : m === 60 ? t.doc_schedule_hourly() : t.doc_schedule_hours({ count: m / 60 }));

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const schedule: DocSchedule | null = !when ? null : when === 'daily' ? { type: 'daily', time } : { type: 'every', minutes: Number(when) };
		try {
			await post('docsave', { id: doc.id, prompt, cli, yolo, schedule });
			await con.loadDocs();
			onclose();
		} catch (err) {
			error = (err as Error).message;
		}
	}

	const field = 'rounded-md border border-line-2 bg-background px-1.5 py-1 text-[12px] text-foreground outline-none focus:border-ring';
</script>

<form class="flex flex-none flex-col gap-2 border-b border-line px-3 py-2 text-[12px] text-dim" onsubmit={save} data-doc-settings>
	<label class="flex flex-col gap-1">
		{t.doc_prompt()}
		<textarea class="{field} max-h-64 min-h-20 resize-y font-mono" bind:value={prompt} data-doc-prompt></textarea>
	</label>
	<div class="flex flex-wrap items-center gap-2">
		<select class={field} aria-label="CLI" bind:value={cli} data-doc-cli>
			{#each CLIS as [id, name] (id)}<option value={id}>{name}</option>{/each}
		</select>
		<span>{t.doc_schedule()}</span>
		<select class={field} aria-label={t.doc_schedule()} bind:value={when} data-doc-when>
			<option value="">{t.doc_schedule_off()}</option>
			{#each EVERY as m (m)}<option value={String(m)}>{label(m)}</option>{/each}
			<option value="daily">{t.doc_schedule_daily()}</option>
		</select>
		{#if when === 'daily'}<input class={field} type="time" required aria-label={t.doc_schedule_daily()} bind:value={time} data-doc-time />{/if}
		<label class="flex items-center gap-1"><input type="checkbox" bind:checked={yolo} data-doc-yolo />{t.doc_yolo()}</label>
		<button class="ml-auto rounded-md bg-blue px-2.5 py-1 font-medium text-white enabled:cursor-pointer enabled:hover:bg-blue-hover" data-doc-save>{t.save()}</button>
	</div>
	{#if error}<div class="text-err" role="alert">{error}</div>{/if}
</form>
