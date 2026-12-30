import { get, post } from '#lib/api.js';

// What Spotify plays, shared by the box of the sidebar and its settings. The login and the tokens are
// the server's (spotify.js).

export type Player = { playing: boolean; title: string; artist: string; image: string; progress: number; duration: number; device: string; volume: number | null };
export type Spotify = { clientId: string; loggedIn: boolean; redirect: string; player?: Player | null; devices?: { id: string; name: string }[]; error?: string };

export const spotify = $state<{ data: Spotify | null; error: string }>({ data: null, error: '' });

export async function loadSpotify() {
	try {
		spotify.data = await get<Spotify>('spotify');
	} catch {
		// The last answer stays.
	}
}

/** Sends a command; its failure is shown until the next one succeeds. */
export async function spotifyAct(op: string, value?: string | number) {
	try {
		const answer = await post<{ url?: string }>('spotifyact', { op, value });
		spotify.error = '';
		return answer;
	} catch (e) {
		spotify.error = e instanceof Error ? e.message : String(e);
		return null;
	} finally {
		if (op !== 'login') await loadSpotify();
	}
}
