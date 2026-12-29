// The machines: this computer and the paired Glaring servers. In the local window: their state, and
// which one is shown (a server's own UI in a frame, RemoteView.svelte). In such a frame: what is told
// to the window around it.

import { get, post } from '#lib/api.js';

export type RemoteServer = {
	id: string;
	url: string;
	paired: boolean;
	expired: boolean;
	/** The proxy on this machine the frame loads from, and its key (0 / '' when not paired). */
	port: number;
	key: string;
	reachable: boolean;
	serverVersion: string;
	/** Which of the two has the older version. */
	behind: '' | 'server' | 'local';
	update: { state: '' | 'running' | 'done' | 'failed'; log: string };
	/** Reached over SSH: what was typed, and how the connection is. */
	ssh: {
		target: string;
		state: '' | 'connecting' | 'installing' | 'starting' | 'pairing' | 'up' | 'error';
		error: string;
		detail: string;
	} | null;
};

export type RemoteState = {
	servers: RemoteServer[];
	pairing: { code: string; url: string } | null;
	error: string;
	version: string;
};

/** What a machine has to tell: a tab that needs the user, one that runs, finished ones not looked at. */
export type Signals = { unseen: number; working: boolean; needs: boolean };

/** This window is a server's page inside a local Glaring. */
export const embedded = typeof window !== 'undefined' && window.parent !== window;

/** Messages between the two windows, both ways. */
export type FrameMessage =
	| { hearth: 'ready' }
	| ({ hearth: 'state' } & Signals)
	| { hearth: 'notify'; tab: string; title: string; body: string }
	| { hearth: 'shown'; shown: boolean }
	| { hearth: 'open'; tab: string };

// The window around can only be one of this machine: the server refuses frames, and the local proxy
// that lifts this allows loopback addresses only.
export const tellParent = (m: FrameMessage) => {
	if (embedded) window.parent.postMessage(m, '*');
};

const hostOf = (url: string) => {
	try {
		return new URL(url).host;
	} catch {
		return url;
	}
};
/** The first label of the host name; an IP address stays whole. */
const shortOf = (url: string) => {
	const host = hostOf(url);
	return /^[\d.]+(:\d+)?$|^\[/.test(host) ? host : host.split('.')[0];
};

class Remote {
	state = $state<RemoteState | null>(null);
	/** The server chosen to be shown, '' for this computer. Kept until the next choice. */
	#chosen = $state((typeof localStorage !== 'undefined' && localStorage.consoleRemote) || '');
	/** Per server, as its page tells. */
	signals = $state<Record<string, Signals>>({});
	/** Set to open the settings of the servers: 'add' goes to the address of a new one. */
	manage = $state<'' | 'add' | 'ssh' | 'manage'>('');

	get servers() {
		return this.state?.servers || [];
	}
	get paired() {
		return this.servers.filter((s) => s.paired);
	}
	/** The server in front, '' for this computer. */
	get current() {
		return this.paired.some((s) => s.id === this.#chosen) ? this.#chosen : '';
	}
	/** A server's page is in front. */
	get open() {
		return !!this.current;
	}
	show(id: string) {
		this.#chosen = id;
		localStorage.consoleRemote = id;
	}
	host(s: RemoteServer) {
		return s.ssh ? s.ssh.target : hostOf(s.url);
	}
	/** Short, unless two servers would then be named alike. */
	name(s: RemoteServer) {
		const shortName = (o: RemoteServer) => (o.ssh ? o.ssh.target.split('@').pop()!.split('.')[0] : shortOf(o.url));
		const short = shortName(s);
		return this.servers.some((o) => o.id !== s.id && shortName(o) === short) ? this.host(s) : short;
	}
	get unseen() {
		return this.paired.reduce((n, s) => n + (this.signals[s.id]?.unseen || 0), 0);
	}
	async load(refresh = false) {
		try {
			this.state = await get<RemoteState>('remote', refresh ? { refresh: '1' } : {});
		} catch {
			/* keep */
		}
	}
	async act(action: 'pair' | 'cancel' | 'forget' | 'update' | 'ssh' | 'reconnect' | 'allowroot', arg: { url?: string; id?: string; target?: string } = {}) {
		this.state = await post<RemoteState>('remoteact', { action, ...arg });
		if (action === 'forget' && arg.id) {
			if (this.#chosen === arg.id) this.show('');
			delete this.signals[arg.id];
		}
	}
}

export const remote = new Remote();
