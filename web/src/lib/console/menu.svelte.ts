// The one pop-up of the console at a time: the "new console" menu of a folder, the sort menu, the
// colour picker of a section or the worktree menus. Opened next to the element that was clicked.

type Point = { getBoundingClientRect: () => DOMRect };
export const at = (e: MouseEvent): Point => {
	const rect = new DOMRect(e.clientX, e.clientY, 0, 0);
	return { getBoundingClientRect: () => rect };
};

export type MenuState =
	| { type: 'new'; cwd: string; anchor: HTMLElement }
	| { type: 'sort'; anchor: HTMLElement }
	// The bots that can take over from a tab.
	| { type: 'handover'; tab: string; anchor: HTMLElement }
	| { type: 'color'; key: string; anchor: HTMLElement }
	// The worktrees of a section, from its badge.
	| { type: 'wt-list'; key: string; cwd: string; anchor: HTMLElement }
	// Right click: opened at the pointer, so the anchor is just a point.
	| { type: 'repo'; key: string; cwd: string; git: boolean; anchor: Point }
	| { type: 'worktree'; key: string; cwd: string; anchor: Point }
	// Dialogs in the middle of the window.
	| { type: 'wt-new' | 'wt-open'; key: string; cwd: string; anchor?: undefined }
	| null;

class Menu {
	state = $state<MenuState>(null);
	/** Opens a menu, or closes it when the same one is open. */
	toggle(m: NonNullable<MenuState>) {
		const s = this.state;
		if (s && s.type === m.type && s.anchor === m.anchor) this.state = null;
		else this.state = m;
	}
	close() {
		this.state = null;
	}
}

export const menu = new Menu();
