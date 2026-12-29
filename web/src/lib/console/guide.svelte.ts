// The setup guide of a new installation (SetupGuide.svelte): where it is and what is chosen but not
// yet confirmed. Only "Continue" writes a step's choices to the settings; skipping or closing does
// not. Look and language are the exception, they apply as they are chosen.

import { settings } from '#lib/settings.svelte.js';
import { embedded } from './remote.svelte.js';
import { con } from './store.svelte.js';
import { solo } from './windows.svelte.js';

export const GUIDE_STEPS = ['look', 'ai', 'status', 'folder'] as const;

/** Survives a reload of this window: an install may take a while. */
const KEY = 'glaringGuide';

export const notifyPermission = () => (typeof Notification === 'undefined' ? '' : Notification.permission);

class Guide {
	open = $state(false);
	/** Out of the way while something runs in a terminal; a button brings it back. */
	minimized = $state(false);
	step = $state(0);
	/** Started from the settings, not by itself. */
	rerun = $state(false);

	/** '1' always, '0' never, '' ask. */
	hooks = $state('');
	notify = $state(false);
	folder = $state('');
	/** '' PowerShell, 'cmd'. */
	shell = $state('');

	get shown() {
		return this.open && !this.minimized;
	}

	/** Opens the guide by itself on a new installation, or again where a reload interrupted it. */
	boot() {
		// Not in the server's page inside a local Glaring, nor in a window of a single page.
		if (this.open || embedded || solo || !settings.db) return;
		let saved: { step?: number; minimized?: boolean; rerun?: boolean } | null = null;
		try {
			saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
		} catch {
			/* start over */
		}
		if (!saved?.rerun && !(settings.env.newInstall && settings.get('setupGuide') !== 'done')) return;
		this.start(!!saved?.rerun);
		this.step = Math.max(0, Math.min(GUIDE_STEPS.length - 1, saved?.step || 0));
		this.minimized = !!saved?.minimized;
		this.#save();
	}

	start(rerun: boolean) {
		const hooks = settings.get('agentHooks');
		const answered = Object.keys(settings.json('agentHooksCli', {})).length > 0;
		// The recommendation is preselected only where nothing was decided and nobody asked to look again.
		this.hooks = hooks ?? (rerun || answered ? '' : '1');
		const notify = settings.get('consoleNotify');
		// Never preselected where switching it on would bring up the browser's question.
		this.notify = notifyPermission() === 'granted' && (notify === '1' || (!rerun && notify === null));
		this.folder = settings.homeDir();
		this.shell = settings.get('shellStart') || '';
		this.rerun = rerun;
		this.step = 0;
		this.minimized = false;
		this.open = true;
		this.#save();
	}

	go(step: number) {
		this.step = Math.max(0, Math.min(GUIDE_STEPS.length - 1, step));
		this.#save();
	}

	minimize() {
		this.minimized = true;
		this.#save();
	}

	resume() {
		this.minimized = false;
		this.#save();
	}

	/** Writes the choices of the current step. */
	#confirm() {
		const id = GUIDE_STEPS[this.step];
		if (id === 'status') {
			if (this.hooks !== (settings.get('agentHooks') || '')) {
				// Replaces the answers given per CLI, as in the settings.
				settings.set('agentHooksCli', null);
				settings.set('agentHooks', this.hooks);
			}
			if (notifyPermission() === 'granted' && this.notify !== (settings.get('consoleNotify') === '1')) settings.set('consoleNotify', this.notify ? '1' : '0');
		} else if (id === 'folder') {
			const folder = this.folder.trim();
			if (folder && folder !== settings.homeDir()) settings.set('homeDir', folder);
			if (settings.env.platform === 'win32' && this.shell !== (settings.get('shellStart') || '')) settings.set('shellStart', this.shell);
		}
		void settings.flush(false);
	}

	/** On to the next step, or done after the last one. */
	next(confirm: boolean) {
		if (confirm) this.#confirm();
		if (this.step < GUIDE_STEPS.length - 1) this.go(this.step + 1);
		else this.finish();
	}

	/** Done or closed: not shown again by itself. */
	finish() {
		settings.set('setupGuide', 'done');
		void settings.flush(false);
		this.close();
	}

	/** Takes the guide off this window. */
	close() {
		this.open = false;
		sessionStorage.removeItem(KEY);
		requestAnimationFrame(() => con.cur?.term.focus());
	}

	#save() {
		sessionStorage.setItem(KEY, JSON.stringify({ step: this.step, minimized: this.minimized, rerun: this.rerun }));
	}
}

export const guide = new Guide();
