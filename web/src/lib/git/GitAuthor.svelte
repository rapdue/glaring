<script lang="ts">
	// Who commits in this repository are made as: its own setting or an inherited one, and a form
	// to set or remove its own.
	import { onMount } from 'svelte';
	import { get, post } from '#lib/api.js';
	import { t } from '#lib/i18n.svelte.js';

	let { repo }: { repo: string } = $props();

	type Field = { value: string; own: boolean; inherited: string };
	let author = $state<{ name: Field; email: Field } | null>(null);
	let editing = $state(false);
	let name = $state('');
	let email = $state('');
	let error = $state('');

	const own = $derived(!!author && (author.name.own || author.email.own));
	const source = $derived(!author || !(author.name.value || author.email.value) ? '' : author.name.own && author.email.own ? t.author_own() : own ? t.author_mixed() : t.author_inherited());

	const fail = (e: unknown) => (error = e instanceof Error ? e.message : String(e));
	const load = () =>
		get<{ name: Field; email: Field }>('gitauthor', { repo }).then((a) => {
			author = a;
			error = '';
		}, fail);
	onMount(load);

	// Only the repository's own values are filled in; an inherited one shows as the placeholder.
	function edit() {
		name = author?.name.own ? author.name.value : '';
		email = author?.email.own ? author.email.value : '';
		editing = true;
	}
	async function save(n: string, e: string) {
		error = '';
		try {
			await post('setgitauthor', { repo, name: n, email: e });
		} catch (x) {
			return fail(x);
		}
		editing = false;
		await load();
	}

	const input = 'h-7 w-full rounded-lg border border-line-2/80 bg-field px-2 text-xs text-foreground outline-none placeholder:text-dim-2 focus:border-ring';
	const btn = 'h-7 rounded-lg border border-line-2/80 bg-secondary px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-hover-2';
</script>

<svelte:window onfocus={load} />

<div class="mt-2 rounded-lg border border-line-2/70 px-2.5 py-2 text-[11px] text-dim" data-author>
	{#if author}
		<div class="flex items-center gap-2">
			<span class="font-semibold text-foreground">{t.author()}</span>
			{#if source}<span class="rounded px-1.5 py-px text-[10px] {own ? 'bg-link-bg text-link' : 'bg-hover-2'}" data-author-source={own ? 'own' : 'inherited'}>{source}</span>{/if}
			{#if !editing}<button class="ml-auto font-medium text-link hover:underline" onclick={edit} data-author-change>{t.author_change()}</button>{/if}
		</div>
		{#if !editing}
			<div class="mt-0.5 break-all select-text" data-author-value>
				{author.name.value || `${t.author_name()}: ${t.author_unset()}`} &lt;{author.email.value || t.author_unset()}&gt;
			</div>
		{:else}
			<form class="mt-1.5 flex flex-col gap-1.5" onsubmit={(e) => (e.preventDefault(), save(name, email))}>
				<input class={input} bind:value={name} aria-label={t.author_name()} placeholder={author.name.inherited || t.author_name()} data-author-name />
				<input class={input} bind:value={email} aria-label={t.author_email()} placeholder={author.email.inherited || t.author_email()} data-author-email />
				<div class="flex flex-wrap gap-1.5">
					<button class={btn} data-author-save>{t.author_save()}</button>
					{#if own}<button type="button" class={btn} onclick={() => save('', '')} data-author-inherit>{t.author_inherit()}</button>{/if}
					<button type="button" class={btn} onclick={() => (editing = false)}>{t.cancel()}</button>
				</div>
			</form>
		{/if}
	{/if}
	{#if error}<div class="text-err" role="alert">{error}</div>{/if}
</div>
