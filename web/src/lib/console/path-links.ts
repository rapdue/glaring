// Local paths in the terminal's text open on click: a folder in the file manager, a Windows program or installer starts
// (after asking), any other file opens in VS Code.
// Which of the candidates exist, the server tells.

import type { IBufferCell, ILink, Terminal } from '@xterm/xterm';
import { post } from '#lib/api.js';
import { openInEditor, revealPath, runFile } from './actions.js';

export type PathCandidate = { path: string; line: number; start: number; end: number };
type Found = { path: string; dir: boolean } | null;

// In quotes a path may hold spaces; else it ends at one, at a quote or at a bracket.
const TOKEN = /"([^"]+)"|'([^']+)'|`([^`]+)`|([^\s"'`<>|*?()=,;]+)/g;

/** What in a line of text could be a local path, with a line number as in file.js:12 or file.js:12:3. */
export function pathCandidates(text: string): PathCandidate[] {
	const out: PathCandidate[] = [];
	for (const m of text.matchAll(TOKEN)) {
		const quoted = m[4] === undefined;
		const start = m.index + (quoted ? 1 : 0);
		const raw = (m[1] ?? m[2] ?? m[3] ?? m[4]).replace(/[.:]+$/, '');
		const at = /:(\d+)(?::\d+)?$/.exec(raw);
		const path = at ? raw.slice(0, at.index) : raw;
		// Not a URL or a network path, and something that sets a path apart from a word.
		if (path.includes('://') || /^[\\/]{2}/.test(path) || !/[\\/]|\.[A-Za-z0-9]{1,8}$|^~$/.test(path)) continue;
		if (/^[\\/.]+$/.test(path)) continue;
		out.push({ path, line: at ? Number(at[1]) : 0, start, end: start + raw.length });
	}
	return out.slice(0, 50);
}

/** A resolved Windows path (with its drive) of something that runs: an .exe or an .msi. */
export const isProgram = (path: string) => /^[a-z]:.*\.(exe|msi)$/i.test(path);

// The line a row belongs to, over its wrapped rows, with the cell of every character.
function lineAt(term: Terminal, y: number) {
	const buf = term.buffer.active;
	let first = y - 1;
	while (first > 0 && buf.getLine(first)?.isWrapped) first--;
	let text = '';
	const cells: { x: number; y: number; width: number }[] = [];
	let cell: IBufferCell | undefined;
	for (let row = first; row === first || buf.getLine(row)?.isWrapped; row++) {
		const line = buf.getLine(row);
		if (!line) break;
		for (let x = 0; x < line.length; x++) {
			cell = line.getCell(x, cell);
			// Width 0: the second cell of a wide character.
			if (!cell || !cell.getWidth()) continue;
			const chars = cell.getChars() || ' ';
			for (let i = 0; i < chars.length; i++) cells.push({ x: x + 1, y: row + 1, width: cell.getWidth() });
			text += chars;
		}
	}
	return { text, cells };
}

/** Makes the existing paths in the output links; relative ones count from the first folder that has them. */
export function linkPaths(term: Terminal, folders: () => string[]) {
	term.registerLinkProvider({
		provideLinks(y, callback) {
			// A remote server has no desktop to open them on.
			if (document.documentElement.hasAttribute('data-remote')) return callback(undefined);
			const { text, cells } = lineAt(term, y);
			const found = pathCandidates(text);
			if (!found.length) return callback(undefined);
			post<{ found: Found[] }>('resolvepaths', { paths: found.map((c) => c.path), bases: folders() }).then(
				(r) => {
					const links: ILink[] = [];
					found.forEach((c, i) => {
						const hit = r.found[i];
						if (!hit) return;
						const from = cells[c.start], to = cells[c.end - 1];
						links.push({
							text: text.slice(c.start, c.end),
							range: { start: { x: from.x, y: from.y }, end: { x: to.x + to.width - 1, y: to.y } },
							activate: () => void (hit.dir ? revealPath(hit.path) : isProgram(hit.path) ? runFile(hit.path) : openInEditor(hit.path, c.line))
						});
					});
					callback(links);
				},
				() => callback(undefined)
			);
		}
	});
}
