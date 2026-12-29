<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { basicSetup } from 'codemirror';
	import { indentWithTab } from '@codemirror/commands';
	import { Compartment, EditorState } from '@codemirror/state';
	import { EditorView, keymap } from '@codemirror/view';
	import { HighlightStyle, LanguageDescription, indentUnit, syntaxHighlighting } from '@codemirror/language';
	import { languages } from '@codemirror/language-data';
	import { tags as g } from '@lezer/highlight';
	import { get, post } from '#lib/api.js';
	import { t } from '#lib/i18n.svelte.js';
	import { drafts } from './drafts.svelte.js';

	// One text file, coloured and editable. Created anew for every file that is opened.
	let { path, name, text, version, editable }: { path: string; name: string; text: string; version: string; editable: boolean } = $props();

	const lf = (s: string) => s.replace(/\r\n?/g, '\n');
	const file = untrack(() => path);
	const draft = untrack(() => (editable ? drafts.get(file) : undefined));
	// What is on disk, and the version and line ends an edit of it is saved with.
	let disk = untrack(() => lf(text));
	let base = draft?.version ?? untrack(() => version);
	let crlf = draft?.crlf ?? untrack(() => text.includes('\r\n'));
	let dirty = $state(!!draft);
	let conflict = $state(false);
	let busy = $state(false);
	let error = $state('');
	let host: HTMLDivElement;
	let view: EditorView;

	// The colours come from the theme (layout.css).
	const colors = HighlightStyle.define([
		{ tag: [g.keyword, g.modifier, g.operatorKeyword], color: 'var(--syn-keyword)' },
		{ tag: [g.string, g.special(g.string), g.regexp], color: 'var(--syn-string)' },
		{ tag: [g.number, g.bool, g.null, g.atom], color: 'var(--syn-number)' },
		{ tag: [g.function(g.variableName), g.function(g.propertyName), g.labelName], color: 'var(--syn-function)' },
		{ tag: [g.typeName, g.className, g.namespace, g.attributeName], color: 'var(--syn-type)' },
		{ tag: [g.propertyName, g.tagName, g.heading], color: 'var(--syn-property)' },
		{ tag: [g.comment, g.meta], color: 'var(--syn-comment)', fontStyle: 'italic' },
		{ tag: [g.link, g.url], color: 'var(--color-link)' },
		{ tag: g.strong, fontWeight: 'bold' },
		{ tag: g.emphasis, fontStyle: 'italic' }
	]);
	const look = EditorView.theme(
		{
			'&': { height: '100%', fontSize: '12px', color: 'var(--foreground)', backgroundColor: 'var(--background)' },
			'.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6' },
			'.cm-content': { caretColor: 'var(--foreground)' },
			'.cm-cursor': { borderLeftColor: 'var(--foreground)' },
			'&.cm-focused': { outline: 'none' },
			'&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'var(--color-sel)' },
			'.cm-gutters': { backgroundColor: 'var(--background)', color: 'var(--color-dim-2)', border: 'none' },
			'.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--color-hover) 50%, transparent)' },
			'.cm-panels': { backgroundColor: 'var(--color-panel)', color: 'var(--foreground)' },
			'.cm-tooltip': { backgroundColor: 'var(--popover)', border: '1px solid var(--color-line-2)' }
		},
		{ dark: true }
	);

	function changed() {
		const now = view.state.doc.toString();
		dirty = now !== disk;
		if (dirty) drafts.set(file, { text: now, version: base, crlf });
		else drafts.delete(file);
	}

	async function save(force = false) {
		if (!editable || busy || (!dirty && !force)) return;
		busy = true;
		error = '';
		const now = view.state.doc.toString();
		try {
			const r = await post<{ conflict?: boolean; version: string }>('savefile', { path: file, text: crlf ? now.replace(/\n/g, '\r\n') : now, version: base, force });
			conflict = !!r.conflict;
			if (!r.conflict) {
				base = r.version;
				disk = now;
				changed();
			}
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
		}
	}

	/** Drops the edit and shows the file as it is now. */
	async function reload() {
		error = '';
		try {
			const d = await get<{ text: string; version: string }>('readfile', { path: file });
			disk = lf(d.text);
			base = d.version;
			crlf = d.text.includes('\r\n');
			view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: disk } });
			conflict = false;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	onMount(() => {
		const language = new Compartment();
		view = new EditorView({
			parent: host,
			state: EditorState.create({
				doc: draft?.text ?? disk,
				extensions: [
					keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => (void save(), true) }, indentWithTab]),
					basicSetup,
					indentUnit.of(/^\t/m.test(disk) ? '\t' : (/^ {2,}(?=\S)/m.exec(disk)?.[0] ?? '  ')),
					EditorState.readOnly.of(!untrack(() => editable)),
					language.of([]),
					syntaxHighlighting(colors),
					look,
					EditorView.updateListener.of((u) => u.docChanged && changed())
				]
			})
		});
		let gone = false;
		// Each language is its own chunk, fetched when a file needs it.
		LanguageDescription.matchFilename(languages, untrack(() => name))
			?.load()
			.then((support) => !gone && view.dispatch({ effects: language.reconfigure(support) }))
			.catch((e) => console.warn('language', e));
		return () => {
			gone = true;
			view.destroy();
		};
	});

	const btn = 'rounded-md border border-line-2 px-2.5 py-1 text-xs transition-colors hover:bg-hover-2 disabled:opacity-40';
</script>

<div class="min-h-0 flex-1 overflow-hidden" bind:this={host} data-editor></div>
{#if dirty || conflict || error || !editable}
	<div class="flex flex-none items-center gap-2.5 border-t border-line bg-panel px-3.5 py-1.5 text-xs" data-editor-bar>
		{#if !editable}
			<span class="text-dim">{t.editor_read_only()}</span>
		{:else}
			<span class={conflict || error ? 'text-err' : 'text-warn-text'}>{error || (conflict ? t.editor_conflict() : t.editor_unsaved())}</span>
			<span class="flex-1"></span>
			<button class={btn} onclick={reload} data-discard>{conflict ? t.editor_reload() : t.editor_discard()}</button>
			<button class="{btn} border-blue bg-blue text-white hover:bg-blue-hover" disabled={busy} onclick={() => save(conflict)} data-save>{conflict ? t.editor_overwrite() : t.editor_save()}</button>
		{/if}
	</div>
{/if}
