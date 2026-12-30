// Glaring's own "are you sure?" (ConfirmDialog.svelte), in place of the browser's confirm().
type Question = { text: string; ok: string; done: (yes: boolean) => void };

export const asking = $state<{ q: Question | null }>({ q: null });

export function ask(text: string, ok = 'OK') {
	asking.q?.done(false); // only one at a time
	return new Promise<boolean>((resolve) => {
		asking.q = {
			text,
			ok,
			done: (yes) => {
				asking.q = null;
				resolve(yes);
			}
		};
	});
}
