import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { saveSettings, tempDir, terminalText, typeInTerminal } from './helpers';

/** Stands in for the CLI: shows a page through MCP, then takes pasted text and prints it on Enter. */
const fakeCli = (html: string) => `process.stdin.setRawMode(true);
let got = '';
process.stdin.on('data', d => { got += d; if (got.includes('\\r')) { console.log('got[' + got.replace(/\\x1b\\[20[01]~/g, '').trim() + ']'); process.exit(); } });
const e = process.env;
process.stdout.write('\\x1b[?2004h');
// Reports like the hooks of a CLI do: the terminal is no longer at the shell's prompt.
fetch(e.GLARING_HOOK_URL + '?tab=' + e.GLARING_TAB + '&event=Stop&cli=claude', { method: 'POST', headers: { 'x-glaring-token': e.GLARING_HOOK_TOKEN } })
	.then(() => fetch(e.GLARING_MCP_URL, { method: 'POST', headers: { 'x-glaring-token': e.GLARING_HOOK_TOKEN, 'x-glaring-tab': e.GLARING_TAB },
	body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'show_page', arguments: { title: 'Slow tests', html: ${JSON.stringify(html)} } } }) }));`;

async function listen(handler: http.RequestListener) {
	const server = http.createServer(handler);
	await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
	return { server, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
}

const reset = { 'consoleTabs@e2e': null, consoleSecs: null, consolePages: null, consoleSecPage: null, consoleViews: null };

test('a page of the CLI is cut off from the network and only offers text', async ({ page, request }) => {
	const hits: string[] = [];
	const { server, url } = await listen((req, res) => (hits.push(req.url!), res.end('out')));
	const html = `<p id="x">"quoted" &amp; done</p><button onclick="parent.postMessage({glaring:'reply',text:'fix\\nthe slow one'},'*')">Do it</button>
<button id="leave" onclick="location.href='${url}/navigated'">Leave</button>
<script>fetch('${url}/fetched').catch(()=>{});new Image().src='${url}/image'</script>`;
	await saveSettings(request, { ...reset, homeDir: tempDir('home') });
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	const file = path.join(tempDir('cli'), 'cli.js');
	fs.writeFileSync(file, fakeCli(html));
	await typeInTerminal(page, `node '${file.replace(/\\/g, '/')}'`);

	// The tab one looks at shows it at once.
	const doc = page.frameLocator('[data-doc] iframe').frameLocator('iframe');
	await expect(doc.locator('#x')).toHaveText('"quoted" & done');
	if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
	// The page sets no colours: it has those of the theme.
	const background = () => doc.locator('html').evaluate((e) => getComputedStyle(e).backgroundColor);
	expect(await background()).toBe('rgb(36, 41, 51)');
	await doc.getByText('Do it').click();
	await expect(page.locator('[data-doc-offered="ok"]')).toBeVisible();
	await doc.locator('#leave').click();
	await page.waitForTimeout(1000);
	expect(hits).toEqual([]);

	// Back to the terminal: the text is in the input line, and the user sends it.
	await page.locator('[data-doc-back]').click();
	await expect(terminalText(page)).not.toContainText('got[');
	await page.locator('.pane.act textarea').press('Enter');
	await expect(terminalText(page)).toContainText('got[fix the slow one]');

	// Saved under its section: there without the tab that showed it, and after a reload.
	await page.locator('[data-id] [data-title]').hover();
	await page.locator('[data-id]').getByRole('button', { name: 'Close' }).click();
	await page.reload();
	await page.locator('[data-doc-row="Slow tests"] [data-doc-open]').click();
	await expect(page.locator('[data-doc]')).toContainText('Slow tests');
	await expect(doc.locator('#x')).toHaveText('"quoted" & done');

	// The page can be told how to be built again.
	await page.locator('[data-doc-setup]').click();
	await page.locator('[data-doc-prompt]').fill('list the slow tests');
	await page.locator('[data-doc-when]').selectOption('daily');
	await page.locator('[data-doc-time]').fill('07:30');
	await page.locator('[data-doc-save]').click();
	await expect(page.locator('[data-doc-settings]')).toBeHidden();
	await page.locator('[data-doc-setup]').click();
	await expect(page.locator('[data-doc-prompt]')).toHaveValue('list the slow tests');
	await expect(page.locator('[data-doc-time]')).toHaveValue('07:30');
	await page.locator('[data-doc-setup]').click();

	// Closing the section asks first; refused, everything stays.
	const asked = page.locator('[data-confirm]');
	await page.locator('[data-close-grp]').dispatchEvent('click');
	await expect(asked).toContainText('saved pages (1)');
	await page.keyboard.press('Escape');
	await expect(asked).toHaveCount(0);
	await expect(page.locator('[data-doc-row]')).toHaveCount(1);
	await page.locator('[data-close-grp]').dispatchEvent('click');
	await page.locator('[data-confirm-ok]').click();
	await expect(page.locator('[data-doc-row]')).toHaveCount(0);
	await expect(page.locator('[data-doc]')).toHaveCount(0);
	await expect.poll(async () => (await (await request.get('/api/docs')).json()).docs).toEqual([]);
	server.close();
});

test('a folder view shows a web page for the folder of the tab', async ({ page, request }) => {
	const { server, url } = await listen((req, res) => {
		res.writeHead(200, { 'Content-Type': 'text/html' });
		res.end(`<p>folder=${new URL(req.url!, 'http://x').searchParams.get('cwd')}</p>`);
	});
	const home = tempDir('home');
	await saveSettings(request, { ...reset, homeDir: home });
	await page.goto('/settings');
	await page.locator('[data-cat="general"]').click();
	await page.locator('[data-view-name]').fill('Board');
	await page.locator('[data-view-url]').fill(`${url}/?cwd={folder}`);
	await page.locator('[data-view-add]').click();
	await expect(page.locator('[data-view-row="Board"]')).toBeVisible();
	if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-settings.png') });
	await page.locator('[data-page="settings"] [data-back]').click();

	await page.locator('[data-show-view="Board"]').click();
	await expect(page.frameLocator('[data-folder-view] iframe').locator('p')).toHaveText(`folder=${home}`);
	if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-view.png') });
	// Files takes its place, and the same button closes the view.
	await page.locator('[data-show-files]').click();
	await expect(page.locator('[data-folder-view]')).toHaveCount(0);
	await page.locator('[data-show-view="Board"]').click();
	await page.locator('[data-show-view="Board"]').click();
	await expect(page.locator('[data-folder-view]')).toHaveCount(0);
	server.close();
});
