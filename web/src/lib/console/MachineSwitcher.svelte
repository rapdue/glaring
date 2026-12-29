<script lang="ts">
	// At the bottom of the sidebar, also below a server's page: the machine shown, and the menu to
	// change it. A dot tells of a machine that has something: needs the user, runs, or has finished.
	import { tick } from 'svelte';
	import { DropdownMenu } from 'bits-ui';
	import Monitor from '@lucide/svelte/icons/monitor';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import Check from '@lucide/svelte/icons/check';
	import Plus from '@lucide/svelte/icons/plus';
	import Cog from '@lucide/svelte/icons/settings';
	import Terminal from '@lucide/svelte/icons/terminal';
	import { t } from '#lib/i18n.svelte.js';
	import { con } from './store.svelte.js';
	import { remote, type Signals } from './remote.svelte.js';

	let { onmanage }: { onmanage: (what: 'add' | 'ssh' | 'manage') => void } = $props();

	let open = $state(false);
	/** An item was chosen: the focus goes where that leads, not back to the button. */
	let chosen = false;

	const local = $derived<Signals>({ unseen: con.unseen, working: con.tabs.some((t) => t.working), needs: con.tabs.some((t) => t.needsYou) });
	const machines = $derived([
		{ id: '', name: t.machine_this(), title: '', signals: local },
		...remote.paired.map((s) => ({ id: s.id, name: remote.name(s), title: s.ssh ? `SSH ${s.ssh.target}` : s.url, signals: remote.signals[s.id] }))
	]);
	const current = $derived(machines.find((m) => m.id === remote.current) || machines[0]);
	// The button: what the machines that are not shown have to tell.
	const others = $derived.by<Signals>(() => {
		const rest = machines.filter((m) => m.id !== current.id);
		return { needs: rest.some((m) => m.signals?.needs), working: rest.some((m) => m.signals?.working), unseen: rest.reduce((n, m) => n + (m.signals?.unseen || 0), 0) };
	});

	async function show(id: string) {
		chosen = true;
		remote.show(id);
		await tick();
		// After the menu has let go of the focus.
		setTimeout(() => {
			if (id) document.querySelector<HTMLIFrameElement>(`[data-frame="${id}"] iframe`)?.focus();
			else con.cur?.term.focus();
		});
	}
	function manage(what: 'add' | 'ssh' | 'manage') {
		chosen = true;
		remote.show('');
		onmanage(what);
	}

	const item = 'flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12.5px] text-foreground/90 transition-colors outline-none data-highlighted:bg-hover-2 data-highlighted:text-white';
</script>

{#snippet dot(s: Signals | undefined)}
	{#if s?.needs}<span class="size-[7px] flex-none rounded-full bg-warn shadow-[0_0_0_2px_rgba(245,158,11,0.35)]" data-machine-dot="needs"></span>{:else if s?.working}<span class="size-[7px] flex-none animate-pulse rounded-full bg-warn" data-machine-dot="working"></span>{:else if s?.unseen}<span class="size-[7px] flex-none rounded-full bg-link" data-machine-dot="done"></span>{/if}
{/snippet}

<DropdownMenu.Root bind:open>
	<DropdownMenu.Trigger
		class="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] font-medium text-foreground transition-colors outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-hover"
		title={t.machine_switch()}
		data-machine
	>
		<Monitor class="size-4 flex-none text-dim" />
		<span class="truncate" data-machine-name>{current.name}</span>
		{@render dot(others)}
		<ChevronsUpDown class="ml-auto size-3.5 flex-none text-dim" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			class="z-50 max-h-[var(--bits-dropdown-menu-content-available-height)] w-[max(var(--bits-dropdown-menu-anchor-width),220px)] max-w-[320px] overflow-y-auto rounded-xl border border-line-2 bg-popover/95 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-md outline-none"
			side="top"
			align="start"
			sideOffset={6}
			collisionPadding={8}
			onCloseAutoFocus={(e) => {
				if (chosen) e.preventDefault();
				chosen = false;
			}}
			data-machine-menu
		>
			<DropdownMenu.RadioGroup value={current.id || 'local'}>
				{#each machines as m (m.id)}
					<DropdownMenu.RadioItem class="{item} {m.id === current.id ? 'bg-sel' : ''}" value={m.id || 'local'} title={m.title} onSelect={() => show(m.id)} data-machine-item={m.id || 'local'}>
						<Monitor class="size-4 flex-none text-dim" />
						<span class="truncate">{m.name}</span>
						{@render dot(m.signals)}
						<span class="ml-auto w-3.5 flex-none text-link">{#if m.id === current.id}<Check class="size-3.5" />{/if}</span>
					</DropdownMenu.RadioItem>
				{/each}
			</DropdownMenu.RadioGroup>
			<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-line-2" />
			<DropdownMenu.Item class={item} onSelect={() => manage('add')} data-machine-add><Plus class="size-4 flex-none text-dim" />{t.machine_add()}</DropdownMenu.Item>
			<DropdownMenu.Item class={item} onSelect={() => manage('ssh')} data-machine-add-ssh><Terminal class="size-4 flex-none text-dim" />{t.machine_add_ssh()}</DropdownMenu.Item>
			<DropdownMenu.Item class={item} onSelect={() => manage('manage')} data-machine-manage><Cog class="size-4 flex-none text-dim" />{t.machine_manage()}</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
