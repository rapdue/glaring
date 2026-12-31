<script lang="ts">
	import { onMount } from 'svelte';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import { AGENTS, isAgent } from '#lib/agents.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { t } from '#lib/i18n.svelte.js';
	import { settings } from '#lib/settings.svelte.js';
	import GlaringIcon from './GlaringIcon.svelte';
	import { DEFAULT_KEYWORDS, mascot, type MascotRule } from './mascot.svelte.js';
	import { con } from './store.svelte.js';
	import { btn, card, desc, field, head, lab, row } from './settings-ui.js';

	let testResult = $state('');
	let testMeta = $state('');
	let testErr = $state('');
	let testing = $state(false);

	onMount(() => {
		mascot.loadInfo();
	});

	const installed = $derived(mascot.info?.installed || []);
	const activeCli = $derived(mascot.cli || installed[0] || 'claude');
	const presets = $derived(mascot.info?.presets?.[activeCli] || []);

	function cliLabel(k: string) {
		return isAgent(k) ? AGENTS[k].full : k;
	}

	function ruleValue(dir: string): string {
		const r = mascot.rules[con.pk(dir)];
		if (!r) return 'default';
		if (r.mode === 'cli' && r.cli) return 'cli:' + r.cli;
		return r.mode;
	}

	function onRuleChange(dir: string, val: string) {
		if (val === 'default') mascot.setRule(dir, null);
		else if (val === 'local') mascot.setRule(dir, { mode: 'local' });
		else if (val === 'nocode') mascot.setRule(dir, { mode: 'nocode' });
		else if (val.startsWith('cli:')) {
			const cli = val.slice(4);
			const next: MascotRule = { mode: 'cli', cli };
			mascot.setRule(dir, next);
		}
	}

	function shortDir(dir: string) {
		const parts = dir.replace(/[\\/]+$/, '').split(/[\\/]/);
		return parts[parts.length - 1] || dir;
	}

	async function runTest() {
		testing = true;
		testErr = '';
		testResult = '';
		testMeta = '';
		const r = await mascot.getQuip({ event: 'test', forceCli: mascot.quips === 'cli' });
		testing = false;
		if (r.error) testErr = r.error;
		else {
			testResult = r.text;
			testMeta = r.ms ? `${r.via} · ${(r.ms / 1000).toFixed(1)}s` : r.via;
		}
	}
</script>

{#snippet seg(value: string, options: string[][], pick: (v: string) => void, name: string)}
	<span class="inline-flex max-w-full flex-none flex-wrap rounded-lg border border-line-2/80 bg-field p-0.5" data-seg={name}>
		{#each options as [v, l] (v)}
			<button
				type="button"
				class="rounded-md px-3 py-1 text-xs font-medium transition-colors {value === v ? 'bg-sel text-foreground ring-1 ring-link-border' : 'text-dim hover:text-foreground'}"
				aria-pressed={value === v}
				onclick={() => pick(v)}
				data-v={v}>{l}</button
			>
		{/each}
	</span>
{/snippet}

<section data-mascot-settings>
	<div class="{head} flex items-center gap-2">
		<GlaringIcon size={14} animated={mascot.enabled} />
		{t.mascot_title()}
	</div>
	<div class={card}>
		<div class={row}>
			<span class={lab}>{t.mascot_enable()}<span class={desc}>{t.mascot_enable_desc()}</span></span>
			<Switch checked={mascot.enabled} onCheckedChange={(on) => settings.set('mascotEnabled', on ? '1' : '0')} data-set="mascotEnabled" />
		</div>

		{#if mascot.enabled}
			<div class={row}>
				<span class={lab}>{t.mascot_mode()}<span class={desc}>{t.mascot_mode_desc()}</span></span>
				{@render seg(
					mascot.mode,
					[
						['logo', t.mascot_mode_logo()],
						['pagebar', t.mascot_mode_pagebar()],
						['roam', t.mascot_mode_roam()]
					],
					(v) => settings.set('mascotMode', v),
					'mascotMode'
				)}
			</div>

			<div class={row}>
				<span class={lab}>{t.mascot_quips()}<span class={desc}>{t.mascot_quips_desc()}</span></span>
				{@render seg(
					mascot.quips,
					[
						['off', t.mascot_quips_off()],
						['local', t.mascot_quips_local()],
						['cli', t.mascot_quips_cli()]
					],
					(v) => settings.set('mascotQuips', v),
					'mascotQuips'
				)}
			</div>

			<div class={row}>
				<span class={lab}>
					{t.mascot_bed_place()}
					<span class={desc}>{t.mascot_bed_place_desc()}</span>
				</span>
				<button type="button" class={btn} onclick={() => mascot.resetBed()} data-mascot-bed-reset>{t.mascot_bed_reset()}</button>
			</div>

			{#if mascot.quips !== 'off'}
				<div class={row}>
					<span class={lab}>{t.mascot_lang()}<span class={desc}>{t.mascot_lang_desc()}</span></span>
					{@render seg(
						settings.get('mascotLang') || '',
						[
							['', t.mascot_lang_app()],
							['de', 'Deutsch'],
							['en', 'English']
						],
						(v) => settings.set('mascotLang', v || null),
						'mascotLang'
					)}
				</div>

				<div class={row}>
					<span class={lab}>{t.mascot_tone()}</span>
					{@render seg(
						mascot.tone,
						[
							['cheeky', t.mascot_tone_cheeky()],
							['sarcastic', t.mascot_tone_sarcastic()],
							['motivating', t.mascot_tone_motivating()]
						],
						(v) => settings.set('mascotTone', v),
						'mascotTone'
					)}
				</div>
			{/if}

			{#if mascot.quips === 'cli'}
				<div class={row}>
					<span class={lab}>{t.mascot_cli()}<span class={desc}>{t.mascot_cli_desc()}</span></span>
					<select
						class="{field} min-w-[180px]"
						value={mascot.cli}
						onchange={(e) => {
							settings.set('mascotCli', e.currentTarget.value);
							settings.set('mascotModel', '');
						}}
						data-mascot-cli
					>
						<option value="">{t.mascot_cli_auto()}{installed[0] ? ` (${cliLabel(installed[0])})` : ''}</option>
						{#each installed as c (c)}
							<option value={c}>{cliLabel(c)}</option>
						{/each}
					</select>
				</div>

				<div class={row}>
					<span class={lab}>
						{t.mascot_model()}
						<span class={desc}>{t.mascot_model_desc()}</span>
					</span>
					<div class="flex max-w-full flex-col items-end gap-1.5">
						<input
							class="{field} w-[230px] max-w-full font-mono text-[11.5px]"
							value={mascot.model}
							placeholder={presets[0] || t.mascot_model_default()}
							aria-label={t.mascot_model()}
							onchange={(e) => settings.set('mascotModel', e.currentTarget.value.trim())}
							data-inp="mascotModel"
						/>
						{#if presets.length}
							<div class="flex flex-wrap justify-end gap-1">
								{#each presets as p (p)}
									<button
										type="button"
										class="rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors {mascot.model === p ? 'border-link-border bg-link-bg text-link' : 'border-line-2/80 bg-field text-dim hover:text-foreground'}"
										onclick={() => settings.set('mascotModel', p)}
										data-model-preset={p}>{p}</button
									>
								{/each}
							</div>
						{/if}
					</div>
				</div>

				<div class={row}>
					<span class={lab}>
						{t.mascot_keywords()}
						<span class={desc}>{t.mascot_keywords_desc()}</span>
					</span>
					<span class="flex max-w-full items-center gap-1.5">
						<input
							class="{field} w-[240px] max-w-full font-mono text-[11.5px]"
							value={mascot.keywords}
							placeholder={DEFAULT_KEYWORDS}
							aria-label={t.mascot_keywords()}
							onchange={(e) => settings.set('mascotKeywords', e.currentTarget.value.trim() || null)}
							data-inp="mascotKeywords"
						/>
						<button
							type="button"
							class={btn}
							disabled={mascot.keywords === DEFAULT_KEYWORDS}
							onclick={() => settings.set('mascotKeywords', null)}>{t.reset()}</button
						>
					</span>
				</div>

				<div class={row}>
					<span class={lab}>
						{t.mascot_code_ctx()}
						<span class={desc}>{t.mascot_code_ctx_desc()}</span>
					</span>
					{@render seg(
						mascot.codeContext,
						[
							['off', t.mascot_code_off()],
							['keywords', t.mascot_code_keywords()],
							['full', t.mascot_code_full()]
						],
						(v) => settings.set('mascotCodeContext', v),
						'mascotCodeContext'
					)}
				</div>

				{#if con.secs.length}
					<div class="px-4 py-3">
						<span class={lab}>{t.mascot_rules()}<span class={desc}>{t.mascot_rules_desc()}</span></span>
						<div class="mt-2.5 space-y-1.5">
							{#each con.secs as dir (dir)}
								{@const summary = mascot.scanSummary(dir)}
								{@const busy = !!mascot.scanning[con.pk(dir)]}
								<div class="flex items-center justify-between gap-2 rounded-lg border border-line/70 bg-field/50 px-2.5 py-1.5">
									<span class="min-w-0 flex-1">
										<span class="block truncate text-[12px] font-medium text-foreground">{shortDir(dir)}</span>
										<span class="block truncate font-mono text-[10px] text-dim-2" title={dir}>
											{summary || dir}
										</span>
									</span>
									<button
										type="button"
										class="flex size-7 flex-none items-center justify-center rounded-md border border-line-2/80 bg-field text-dim transition-colors hover:bg-hover-2 hover:text-foreground disabled:opacity-50"
										title={t.mascot_scan_now()}
										disabled={busy}
										onclick={() => mascot.scanSection(dir, true)}
										data-mascot-scan={dir}
									>
										<RefreshCw class="size-3.5 {busy ? 'animate-spin' : ''}" />
									</button>
									<select
										class="{field} max-w-[180px] text-[11.5px]"
										value={ruleValue(dir)}
										onchange={(e) => onRuleChange(dir, e.currentTarget.value)}
										data-mascot-rule={dir}
									>
										<option value="default">{t.mascot_rule_default()}</option>
										<option value="local">{t.mascot_rule_local()}</option>
										<option value="nocode">{t.mascot_rule_nocode()}</option>
										{#each installed as c (c)}
											<option value="cli:{c}">{t.mascot_rule_only({ cli: cliLabel(c) })}</option>
										{/each}
									</select>
								</div>
							{/each}
						</div>
					</div>
				{/if}

				<div class={row}>
					<span class={lab}>
						{t.mascot_test()}
						{#if testResult}
							<span class="{desc} !text-foreground">„{testResult}“ <span class="font-mono text-[10px] text-dim-2">({testMeta})</span></span>
						{:else if testErr}
							<span class="{desc} !text-err">{testErr}</span>
						{/if}
					</span>
					<button type="button" class={btn} disabled={testing} onclick={runTest} data-mascot-test>
						{testing ? t.loading() : t.mascot_test_btn()}
					</button>
				</div>
			{/if}
		{/if}
	</div>
</section>
