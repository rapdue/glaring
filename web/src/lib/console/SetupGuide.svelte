<script lang="ts">
	import { tick, untrack } from 'svelte';
	import X from '@lucide/svelte/icons/x';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Wand from '@lucide/svelte/icons/wand-sparkles';
	import { AGENT_IDS, AGENTS } from '#lib/agents.js';
	import { t } from '#lib/i18n.svelte.js';
	import { settings } from '#lib/settings.svelte.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { con } from './store.svelte.js';
	import { FONT_SIZES, termFont } from './tab.svelte.js';
	import { GUIDE_STEPS, guide, notifyPermission } from './guide.svelte.js';
	import AgentIcon from './AgentIcon.svelte';
	import InstallButton from './InstallButton.svelte';
	import ThemePicker from './ThemePicker.svelte';
	import { btn, card, desc, field, lab, row } from './settings-ui.js';

	let dialog = $state<HTMLDialogElement>();
	let primary = $state<HTMLButtonElement>();
	let moreOpen = $state(false);
	let permission = $state(notifyPermission());

	const win = $derived(settings.env.platform === 'win32');
	const step = $derived(GUIDE_STEPS[guide.step]);
	const last = $derived(guide.step === GUIDE_STEPS.length - 1);
	const title = (id: string) => (id === 'look' ? t.guide_look() : id === 'ai' ? t.ai_assistants() : id === 'status' ? t.guide_status() : win ? t.guide_folder_shell() : t.guide_folder());
	const intro = $derived(step === 'look' ? t.guide_look_desc() : step === 'ai' ? (settings.env.remote ? t.guide_ai_server_desc() : t.guide_ai_desc()) : step === 'status' ? t.guide_status_desc() : t.guide_folder_desc());

	const installed = (k: string) => (con.shellsOk ? con.shells.some((s) => s.id === k) : null);
	const mainCli = (k: string) => con.aiclis?.find((c) => c.main && c.cmd === k);
	const others = $derived((con.aiclis || []).filter((c) => !c.main));

	// A modal dialog: the terminals behind it get neither focus nor keys.
	$effect(() => {
		if (!dialog) return;
		if (!dialog.open) dialog.showModal();
	});
	// Each step starts at "Continue", so that Enter goes on.
	$effect(() => {
		void guide.step;
		if (dialog) untrack(() => tick().then(() => primary?.focus()));
	});
	// Asked each time the step shows: a CLI may have been installed meanwhile.
	$effect(() => {
		if (guide.shown && step === 'ai')
			untrack(() => {
				con.loadShells();
				con.loadAiClis();
			});
		if (guide.shown && step === 'status') permission = notifyPermission();
	});
	// Finished or closed in another window.
	$effect(() => {
		if (guide.open && !guide.rerun && settings.get('setupGuide') === 'done') untrack(() => guide.close());
	});

	// The browser asks only here, on the click that switches notifications on.
	async function setNotify(on: boolean) {
		if (on && notifyPermission() === 'default') await Notification.requestPermission();
		permission = notifyPermission();
		guide.notify = on && permission === 'granted';
	}

	function onKey(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			guide.finish();
		} else if (e.key === 'Enter') {
			// A held key must not run through the steps.
			if (e.repeat) e.preventDefault();
			else if ((e.target as HTMLElement).matches('input')) {
				e.preventDefault();
				guide.next(true);
			}
		}
	}

	const badge = 'rounded-full border border-link-border bg-link-bg px-1.5 py-px text-[10px] font-semibold whitespace-nowrap text-link';
	const choice = 'flex cursor-pointer items-start gap-3 px-4 py-2.5 transition-colors hover:bg-hover has-checked:bg-sel/50';
</script>

{#snippet option(name: string, value: string, current: string, pick: (v: string) => void, label: string, text: string, recommended: boolean)}
	<label class={choice}>
		<input type="radio" class="mt-0.5 flex-none accent-blue" {name} {value} checked={current === value} onchange={() => pick(value)} />
		<span class="min-w-0 flex-1">
			<span class="flex flex-wrap items-center gap-2 text-[13px] text-foreground">{label}{#if recommended}<span class={badge} data-recommended>{t.guide_recommended()}</span>{/if}</span>
			<span class="{desc} block">{text}</span>
		</span>
	</label>
{/snippet}

{#if guide.shown}
	<dialog
		bind:this={dialog}
		class="m-auto max-h-[calc(100dvh-1rem)] w-[min(620px,calc(100vw-1rem))] max-w-none flex-col overflow-hidden rounded-xl border border-line-2 bg-panel p-0 text-foreground shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm open:flex"
		aria-labelledby="guide-title"
		onkeydown={onKey}
		oncancel={(e) => e.preventDefault()}
		data-guide={step}
	>
		<header class="flex-none px-5 pt-4">
			<div class="flex items-center gap-2">
				<img src="/favicon.svg" alt="" class="size-5" />
				<span class="text-[12px] font-medium text-dim">{guide.step === 0 && !guide.rerun ? t.guide_welcome() : t.guide_title()}</span>
				<button type="button" class="ml-auto flex size-7 items-center justify-center rounded-md text-dim transition-colors hover:bg-hover-2 hover:text-foreground" title={t.guide_close()} aria-label={t.guide_close()} onclick={() => guide.finish()} data-guide-close><X class="size-4" /></button>
			</div>
			<nav class="mt-3 flex items-center gap-1.5">
				{#each GUIDE_STEPS as id, i (id)}
					<button type="button" class="group flex h-4 flex-1 items-center" title={title(id)} aria-label={title(id)} aria-current={i === guide.step ? 'step' : undefined} onclick={() => guide.go(i)} data-guide-step={id}>
						<span class="h-1 w-full rounded-full transition-colors {i === guide.step ? 'bg-blue' : i < guide.step ? 'bg-blue/45' : 'bg-line-2 group-hover:bg-dim/60'}"></span>
					</button>
				{/each}
				<span class="ml-1.5 flex-none text-[11px] text-dim tabular-nums">{t.guide_step_of({ step: String(guide.step + 1), total: String(GUIDE_STEPS.length) })}</span>
			</nav>
			<h2 id="guide-title" class="mt-3 text-[18px] font-semibold tracking-tight">{title(step)}</h2>
			<p class="mt-1 text-[12.5px] leading-relaxed text-dim">{intro}</p>
		</header>

		<div class="@container min-h-0 flex-1 overflow-y-auto px-5 py-4">
			{#if step === 'look'}
				<div class={card}>
					<div class={row}>
						<span class={lab}>{t.language()}</span>
						<select class={field} value={settings.get('lang') === 'de' ? 'de' : 'en'} aria-label={t.language()} onchange={(e) => settings.set('lang', e.currentTarget.value)} data-guide-lang>
							<option value="en">English</option>
							<option value="de">Deutsch</option>
						</select>
					</div>
					<div class="px-4 py-3">
						<span class={lab}>{t.theme()}</span>
						<ThemePicker />
					</div>
					<div class={row}>
						<span class={lab}>{t.terminal_font_size()}</span>
						<select class={field} value={String(termFont().fontSize)} aria-label={t.terminal_font_size()} onchange={(e) => settings.set('consoleFontSize', e.currentTarget.value)} data-guide-font>
							{#each FONT_SIZES as n (n)}
								<option value={String(n)}>{n} px</option>
							{/each}
						</select>
					</div>
				</div>
			{:else if step === 'ai'}
				<div class={card}>
					{#each AGENT_IDS as k (k)}
						<div class="{row} !min-h-[48px] !py-2">
							<AgentIcon kind={k} size={20} dim={installed(k) === false} />
							<span class={lab}>{AGENTS[k].full}</span>
							{#if installed(k)}
								<span class="text-[11px] text-ok" data-ai={k}>{t.installed()}</span>
							{:else if installed(k) === null}
								<span class="text-[11px] text-dim" data-ai={k}>…</span>
							{:else}
								<InstallButton c={mainCli(k)} cmd={k} oninstall={() => guide.minimize()} />
							{/if}
						</div>
					{/each}
					<button type="button" class="flex w-full items-center gap-1.5 px-3 py-2 text-left text-[11px] font-semibold tracking-wider text-dim uppercase transition-colors hover:bg-hover hover:text-foreground" title={t.more_ai_tip()} aria-expanded={moreOpen} onclick={() => (moreOpen = !moreOpen)} data-guide-more>
						{#if moreOpen}<ChevronDown class="size-3.5" />{:else}<ChevronRight class="size-3.5" />{/if}
						{t.more_ai()}
					</button>
					{#if moreOpen}
						{#each others as c (c.cmd)}
							<div class="{row} !min-h-[48px] !py-2">
								<AgentIcon kind="" fallback={c.name[0]} size={20} dim={!c.installed} />
								<span class={lab} title={c.cmd}>{c.name}</span>
								{#if c.installed}
									<span class="text-[11px] text-ok" data-ai={c.cmd}>{t.installed()}</span>
								{:else}
									<InstallButton {c} cmd={c.cmd} oninstall={() => guide.minimize()} />
								{/if}
							</div>
						{:else}
							<div class={row}><span class="text-[11px] text-dim">…</span></div>
						{/each}
					{/if}
				</div>
			{:else if step === 'status'}
				<fieldset>
					<legend class="pb-1 text-[13px] font-semibold">{t.agent_hooks()}</legend>
					<p class="pb-2 text-[12px] leading-snug text-dim">{t.guide_hooks_desc()}</p>
					<div class={card} data-guide-hooks>
						{@render option('guide-hooks', '1', guide.hooks, (v) => (guide.hooks = v), t.hooks_always(), t.guide_hooks_always_desc(), true)}
						{@render option('guide-hooks', '', guide.hooks, (v) => (guide.hooks = v), t.hooks_ask(), t.guide_hooks_ask_desc(), false)}
						{@render option('guide-hooks', '0', guide.hooks, (v) => (guide.hooks = v), t.hooks_never(), t.guide_hooks_never_desc(), false)}
					</div>
				</fieldset>
				<div class="{card} mt-3">
					<div class={row}>
						<span class={lab}>
							<span class="flex flex-wrap items-center gap-2">{t.notifications()}<span class={badge} data-recommended>{t.guide_recommended()}</span></span>
							<span class={desc}>{t.guide_notify_desc()}</span>
							{#if permission === 'denied'}<span class="{desc} !text-warn">{t.guide_notify_blocked()}</span>{:else if !permission}<span class="{desc} !text-warn">{t.notify_unsupported()}</span>{/if}
						</span>
						<Switch bind:checked={() => guide.notify, (on) => void setNotify(on)} disabled={!permission || permission === 'denied'} aria-label={t.notifications()} data-guide-notify />
					</div>
				</div>
			{:else}
				<div class={card}>
					<div class={row}>
						<span class={lab}>{t.default_folder()}<span class={desc}>{t.default_folder_desc()}</span></span>
						<input class="{field} w-full font-mono text-[11.5px]" bind:value={guide.folder} aria-label={t.default_folder()} spellcheck="false" data-guide-folder />
					</div>
				</div>
				{#if win}
					<fieldset class="mt-3">
						<legend class="pb-2 text-[13px] font-semibold">{t.shell_start()}</legend>
						<div class={card} data-guide-shell>
							{@render option('guide-shell', '', guide.shell, (v) => (guide.shell = v), t.shell_start_pwsh(), t.guide_shell_pwsh_desc(), true)}
							{@render option('guide-shell', 'cmd', guide.shell, (v) => (guide.shell = v), t.shell_start_cmd(), t.guide_shell_cmd_desc(), false)}
						</div>
					</fieldset>
				{/if}
				<p class="mt-3 text-[12px] text-dim">{t.guide_later()}</p>
			{/if}
		</div>

		<footer class="flex flex-none flex-wrap items-center gap-2 border-t border-line px-5 py-3">
			<button type="button" class="rounded-md px-2 py-1.5 text-[12px] text-dim transition-colors hover:bg-hover-2 hover:text-foreground" onclick={() => guide.next(false)} data-guide-skip>{t.guide_skip()}</button>
			<span class="ml-auto flex gap-2">
				{#if guide.step > 0}
					<button type="button" class={btn} onclick={() => guide.go(guide.step - 1)} data-guide-back>{t.guide_back()}</button>
				{/if}
				<button type="button" bind:this={primary} class="h-8 flex-none rounded-lg border border-blue bg-blue px-4 text-xs font-medium text-white transition-colors hover:bg-blue-hover" onclick={() => guide.next(true)} data-guide-next>{last ? t.guide_finish() : t.guide_next()}</button>
			</span>
		</footer>
	</dialog>
{:else if guide.open}
	<div class="fixed right-3 bottom-3 z-40 flex items-center gap-1 rounded-lg border border-link-border bg-panel p-1 shadow-2xl" data-guide-mini>
		<button type="button" class="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:bg-hover-2" onclick={() => guide.resume()} data-guide-resume>
			<Wand class="size-3.5 text-link" />{t.guide_resume()}<span class="text-[11px] text-dim tabular-nums">{t.guide_step_of({ step: String(guide.step + 1), total: String(GUIDE_STEPS.length) })}</span>
		</button>
		<button type="button" class="flex size-7 items-center justify-center rounded-md text-dim transition-colors hover:bg-hover-2 hover:text-foreground" title={t.guide_close()} aria-label={t.guide_close()} onclick={() => guide.finish()} data-guide-close><X class="size-4" /></button>
	</div>
{/if}
