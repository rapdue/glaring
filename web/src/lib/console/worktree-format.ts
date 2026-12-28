export { baseName } from '#lib/format.js';

/** How long ago, as short as it gets: 5m, 6h, 6d. */
export function fmtAge(ms: number, now = Date.now()) {
	const min = Math.max(0, Math.floor((now - ms) / 60_000));
	return min < 60 ? `${min}m` : min < 24 * 60 ? `${Math.floor(min / 60)}h` : `${Math.floor(min / 1440)}d`;
}
