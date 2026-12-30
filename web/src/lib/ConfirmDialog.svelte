<script lang="ts">
	import { asking } from './confirm.svelte.js';
	import { t } from './i18n.svelte.js';

	// A modal <dialog>: above everything else, keeps the focus and gives it back when closed.
	const open = (el: HTMLDialogElement) => {
		el.showModal();
		el.querySelector<HTMLButtonElement>('[data-confirm-ok]')!.focus();
		return () => el.close();
	};
	const btn = 'cursor-pointer rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors';
</script>

{#if asking.q}
	{const q = $derived(asking.q!)}
	<!-- Keys stay here: Esc must not also close what is behind. -->
	<dialog
		{@attach open}
		class="m-auto w-[min(440px,calc(100vw-2rem))] rounded-xl border border-line-2 bg-popover p-4 text-foreground shadow-2xl shadow-black/60 backdrop:bg-black/60"
		oncancel={(e) => (e.preventDefault(), q.done(false))}
		onkeydown={(e) => e.stopPropagation()}
		onpointerdown={(e) => e.target === e.currentTarget && q.done(false)}
		data-confirm
	>
		<p class="text-[13px] leading-relaxed break-words whitespace-pre-line">{q.text}</p>
		<div class="mt-4 flex justify-end gap-2">
			<button class="{btn} border border-line-2 text-dim hover:bg-hover-2 hover:text-foreground" onclick={() => q.done(false)} data-confirm-cancel>{t.cancel()}</button>
			<button class="{btn} bg-blue text-white hover:bg-blue-hover" onclick={() => q.done(true)} data-confirm-ok>{q.ok}</button>
		</div>
	</dialog>
{/if}
