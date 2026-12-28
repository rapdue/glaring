// xterm.js (5.5 and 6.0) stops drawing a hidden terminal, except through one path: every scroll,
// so every new line, refreshes the selection, and that draws all rows again. In a hidden pane no
// glyph width can be measured (and so none is cached), which made each background tab cost more
// than the visible one. While paused, only remember the selection; xterm applies it when it
// draws again.
import type { Terminal } from '@xterm/xterm';

export function skipHiddenSelectionDraws(term: Terminal) {
	// Private parts of xterm: e2e/hidden.e2e.ts fails should an update change them.
	const render = (term as any)._core?._renderService;
	if (typeof render?.handleSelectionChanged !== 'function') return;
	const draw = render.handleSelectionChanged.bind(render);
	render.handleSelectionChanged = (start: unknown, end: unknown, columnSelectMode: boolean) => {
		if (!render._isPaused) return draw(start, end, columnSelectMode);
		Object.assign(render._selectionState, { start, end, columnSelectMode });
		render._needsSelectionRefresh = true;
		render._needsFullRefresh = true;
	};
}
