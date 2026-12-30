// Server actions the console views share.
import { ask } from '#lib/confirm.svelte.js';
import { post } from '#lib/api.js';
import { t } from '#lib/i18n.svelte.js';

/** Opens a folder in the file manager (Explorer, Finder …). */
export const revealPath = (path: string) => post('reveal', { path }).catch((e) => console.warn('reveal', e));
/** Opens a file or folder in VS Code (optionally at a line). */
export const openInEditor = (path: string, line = 0) => post('openeditor', { path, line }).catch((e) => console.warn('openeditor', e));
/** Starts a program or installer, after asking: the path may come from any output in the terminal. */
export const runFile = async (path: string) => { if (await ask(t.run_file_confirm({ path }))) post('runfile', { path }).catch((e) => console.warn('runfile', e)); };
