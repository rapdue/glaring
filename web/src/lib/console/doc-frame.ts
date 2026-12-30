// The document of a frame that shows a page of an AI CLI. The page may come from text the agent read
// elsewhere: it gets no origin and no network. It sits in a frame of its own inside an outer one,
// whose policy also covers where it may navigate to; the outer one only hands its messages on.

const POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:";

// The theme's colours a page can use as var(--background) and so on.
const COLORS = ['background', 'foreground', 'card', 'muted-foreground', 'border', 'primary', 'primary-foreground'];

/** The theme as defaults in front of the page: what the page sets itself wins. */
function themed(html: string, color: (name: string) => string) {
	const style =
		`<style>:root{color-scheme:dark;${COLORS.map((c) => `--${c}:${color(c)}`).join(';')}}` +
		`html{background:var(--background);color:var(--foreground)}</style>`;
	// After the doctype: in front of it the page would be shown in quirks mode.
	const at = /^\s*<!doctype[^>]*>/i.exec(html)?.[0].length ?? 0;
	return html.slice(0, at) + style + html.slice(at);
}

export function docFrame(html: string, color: (name: string) => string) {
	const inner = themed(html, color).replaceAll('&', '&amp;').replaceAll('"', '&quot;');
	return (
		`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">` +
		`<style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}</style>` +
		`<iframe sandbox="allow-scripts" srcdoc="${inner}"></iframe>` +
		`<script>addEventListener('message',e=>{if(e.source===frames[0])parent.postMessage(e.data,'*')})</script>`
	);
}
