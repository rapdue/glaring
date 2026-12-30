import { get, post } from '#lib/api.js';

// What Spotify plays, shared by the box of the sidebar and its settings. The login and the tokens are
// the server's (spotify.js).

export type Player = { playing: boolean; title: string; artist: string; image: string; progress: number; duration: number; device: string; volume: number | null };
export type Spotify = { clientId: string; loggedIn: boolean; redirect: string; player?: Player | null; devices?: { id: string; name: string }[]; error?: string };

export const spotify = $state<{ data: Spotify | null; error: string }>({ data: null, error: '' });

// Spotify takes some seconds to report a change: until it does, what was chosen here stands.
type Chosen = 'playing' | 'volume';
const expected = new Map<Chosen, { value: Player[Chosen]; until: number }>();

/** Shows a value at once and keeps it against older answers. */
export function choose<K extends Chosen>(key: K, value: Player[K]) {
	const player = spotify.data?.player;
	if (!player) return;
	player[key] = value;
	expected.set(key, { value, until: Date.now() + 6000 });
}

export async function loadSpotify() {
	try {
		const data = await get<Spotify>('spotify');
		for (const [key, e] of expected) {
			if (Date.now() > e.until || data.player?.[key] === e.value) expected.delete(key);
			else if (data.player) Object.assign(data.player, { [key]: e.value });
		}
		spotify.data = data;
	} catch {
		// The last answer stays.
	}
}

/** Sends a command; its failure is shown until the next one succeeds. */
export async function spotifyAct(op: string, value?: string | number) {
	if (op === 'play' || op === 'pause') choose('playing', op === 'play');
	if (op === 'volume') choose('volume', Number(value));
	try {
		const answer = await post<{ url?: string }>('spotifyact', { op, value });
		spotify.error = '';
		// The new song is reported a moment later: ask again soon, not only with the next round.
		if (op === 'next' || op === 'previous') for (const ms of [700, 1800]) setTimeout(loadSpotify, ms);
		return answer;
	} catch (e) {
		expected.clear();
		spotify.error = e instanceof Error ? e.message : String(e);
		return null;
	} finally {
		if (op !== 'login') await loadSpotify();
	}
}
