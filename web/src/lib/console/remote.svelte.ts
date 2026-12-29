// The paired Glaring server. In the local window: its state, and whether its page is shown (the
// server's own UI in a frame, RemoteView.svelte). In that frame: what is told to the window around it.

import { get, post } from '#lib/api.js';

export type RemoteLink = {
	url: string;
	paired: boolean;
	expired: boolean;
	/** The proxy on this machine the frame loads from, and its key (0 / '' when not paired). */
	port: number;
	key: string;
	pairing: { code: string; url: string } | null;
	error: string;
	reachable: boolean;
	version: string;
	serverVersion: string;
	/** Which of the two has the older version. */
	behind: '' | 'server' | 'local';
	update: { state: '' | 'running' | 'done' | 'failed'; log: string };
};

/** This window is the server's page inside a local Glaring. */
export const embedded = typeof window !== 'undefined' && window.parent !== window;

/** Messages between the two windows, both ways. */
export type FrameMessage =
	| { hearth: 'ready' }
	| { hearth: 'state'; unseen: number; working: boolean; needs: boolean }
	| { hearth: 'notify'; tab: string; title: string; body: string }
	| { hearth: 'shown'; shown: boolean }
	| { hearth: 'open'; tab: string };

// The window around can only be one of this machine: the server refuses frames, and the local proxy
// that lifts this allows loopback addresses only.
export const tellParent = (m: FrameMessage) => {
	if (embedded) window.parent.postMessage(m, '*');
};

class Remote {
	link = $state<RemoteLink | null>(null);
	#open = $state(typeof localStorage !== 'undefined' && localStorage.consoleRemote === '1');
	/** Tabs on the server with something new, and whether one is running. */
	unseen = $state(0);
	working = $state(false);
	needs = $state(false);

	/** The server's page is in front. */
	get open() {
		return this.#open && !!this.link?.paired;
	}
	show(v: boolean) {
		this.#open = v;
		localStorage.consoleRemote = v ? '1' : '';
	}
	get host() {
		try {
			return new URL(this.link!.url).host;
		} catch {
			return this.link?.url || '';
		}
	}
	async load(refresh = false) {
		try {
			this.link = await get<RemoteLink>('remote', refresh ? { refresh: '1' } : {});
		} catch {
			/* keep */
		}
	}
	async act(action: 'pair' | 'cancel' | 'forget' | 'update', url = '') {
		this.link = await post<RemoteLink>('remoteact', { action, url });
		if (action === 'forget') {
			this.show(false);
			this.unseen = 0;
			this.working = false;
			this.needs = false;
		}
	}
}

export const remote = new Remote();
