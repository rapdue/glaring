import { settings } from '#lib/settings.svelte.js';

// Web pages of your own next to a tab's files and changes (a board, a dashboard, a preview), set up in
// the settings. `{folder}` in the address is the folder of the tab.

export type FolderView = { id: string; name: string; url: string };

export const folderViews = () => settings.json<FolderView[]>('consoleViews', []);
export const setFolderViews = (views: FolderView[]) => settings.setJson('consoleViews', views);

/**
 * The address for a folder, or '' when it cannot be shown: not http(s), or Glaring's own origin, whose
 * page in a frame could do anything Glaring can.
 */
export function viewUrl(template: string, folder: string, own: string) {
	try {
		const url = new URL(template.trim().replaceAll('{folder}', encodeURIComponent(folder)));
		return /^https?:$/.test(url.protocol) && url.origin !== own ? url.href : '';
	} catch {
		return '';
	}
}
