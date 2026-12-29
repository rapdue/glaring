// The document of a frame that shows a page of an AI CLI. The page may come from text the agent read
// elsewhere: it gets no origin and no network. It sits in a frame of its own inside an outer one,
// whose policy also covers where it may navigate to; the outer one only hands its messages on.

const POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:";

export function docFrame(html: string) {
	const inner = html.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
	return (
		`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">` +
		`<style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}</style>` +
		`<iframe sandbox="allow-scripts" srcdoc="${inner}"></iframe>` +
		`<script>addEventListener('message',e=>{if(e.source===frames[0])parent.postMessage(e.data,'*')})</script>`
	);
}
