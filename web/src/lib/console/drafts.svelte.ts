// Edits not saved yet, by file path. They outlive the file view, which closes when a terminal is
// shown. In memory only: a reload of the page drops them.
import { SvelteMap } from 'svelte/reactivity';

/** text with \n line ends; version is that of the file the edit started from. */
export type Draft = { text: string; version: string; crlf: boolean };
export const drafts = new SvelteMap<string, Draft>();
