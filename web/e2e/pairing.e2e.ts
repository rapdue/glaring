import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { saveSettings, tempDir, terminalText, typeInTerminal } from './helpers';

// The local server of the tests pairs with others that have a passkey login.
const PORT = (Number(process.env.E2E_PORT) || 4469) + 30;
const SERVER = `http://localhost:${PORT}`;
const SECOND = `http://localhost:${PORT + 1}`;
const root = path.join(process.cwd(), '..');
const servers: ChildProcess[] = [];
const envOf = (port: number) => {
	const data = tempDir('paired');
	return { ...process.env, PORT: String(port), GLARING_PUBLIC_URL: `http://localhost:${port}`, GLARING_ID: `e2e-paired-${port}`, GLARING_DATA: data,
		CLAUDE_CONFIG_DIR: path.join(data, 'claude'), CODEX_HOME: path.join(data, 'codex'), COPILOT_HOME: path.join(data, 'copilot') };
};
const envs = { [SERVER]: envOf(PORT), [SECOND]: envOf(PORT + 1) };

/** For looking at it: SHOT=<folder>. */
const shot = async (page: Page, name: string) => {
	if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, name + '.png'), animations: 'disabled' });
};

test.beforeAll(async () => {
	for (const env of Object.values(envs)) {
		execFileSync(process.execPath, ['web/e2e/seed.cjs', env.GLARING_DATA!], { cwd: root });
		const server = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
		servers.push(server);
		await new Promise<void>((resolve) => server.stdout!.on('data', (d) => String(d).includes('Glaring: http') && resolve()));
	}
});
test.afterAll(() => servers.forEach((s) => s.kill()));

/** A page for the servers themselves, with a virtual device for their passkeys. */
async function serverPage(context: BrowserContext) {
	const there = await context.newPage();
	const cdp = await context.newCDPSession(there);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
	});
	return there;
}
/** A passkey on the server; then here: ask for the pairing, there: enter the code. */
async function pair(page: Page, there: Page, url: string) {
	await there.goto(execFileSync(process.execPath, ['server.js', 'setup-link'], { cwd: root, env: envs[url], encoding: 'utf8' }).match(/http\S+/)![0]);
	await there.locator('[data-register]').click();
	await expect(there.locator('[data-st]')).toHaveText('TTY active');
	await page.goto('/settings');
	await page.locator('[data-cat=access]').click();
	await page.locator('[data-remote-url]').fill(url);
	await page.locator('[data-remote-connect]').click();
	const code = (await page.locator('[data-remote-code]').textContent())!;
	await there.goto(url + '/pair');
	await there.locator('[data-pair-code]').fill(code);
	await there.locator('[data-pair-approve]').click();
	await expect(there.locator('[data-pair-done]')).toBeVisible();
	await expect(page.locator('[data-linked]').filter({ hasText: new URL(url).host })).toBeVisible({ timeout: 15_000 });
}

test('pair with servers, work in a terminal, hear of it, switch and remove them', async ({ page, context, request }) => {
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, lang: null, consolePages: null, consoleSecPage: null, homeDir: tempDir('home') });

	const there = await serverPage(context);
	await pair(page, there, SERVER);
	await expect(page.locator('[data-remote-forget]')).toBeVisible();

	// The server's page: its tabs, through the proxy. Chosen at the bottom of the sidebar.
	await page.goto('/');
	const switcher = page.locator('[data-side] [data-machine]');
	const menu = page.locator('[data-machine-menu]');
	await expect(switcher).toContainText('This computer');
	await switcher.click();
	await expect(menu.locator('[data-machine-item="local"]')).toHaveAttribute('aria-checked', 'true');
	await expect(menu.locator('[data-machine-item]')).toHaveCount(2);
	await shot(page, 'menu');
	await page.keyboard.press('Escape');
	await expect(menu).toHaveCount(0);
	await expect(switcher).toBeFocused();
	await switcher.click();
	await page.mouse.click(700, 300);
	await expect(menu).toHaveCount(0);
	await shot(page, 'closed');
	// With the keyboard.
	await switcher.press('Enter');
	await expect(menu.locator('[data-machine-item="local"]')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(menu.locator('[data-machine-item]').nth(1)).toBeFocused();
	await page.keyboard.press('Enter');
	const back = page.locator('[data-remote-view] [data-machine]');
	await expect(back).toContainText('localhost');
	const view = page.frameLocator('[data-remote-view] iframe').first();
	await expect(view.locator('[data-st]')).toHaveText('TTY active', { timeout: 15_000 });
	await view.locator('.pane.act textarea').focus();
	await page.keyboard.insertText('echo on-the-server-$((40+2))');
	await page.keyboard.press('Enter');
	await expect(view.locator('.pane.act .xterm-rows')).toContainText('on-the-server-42');
	// One switcher to see: the server's page has none of its own.
	await expect(view.locator('[data-machine]')).toHaveCount(0);
	await shot(page, 'server-page');
	// A click into the server's page closes the menu; the choice is remembered.
	await back.click();
	await expect(menu).toBeVisible();
	await shot(page, 'server-menu');
	await page.mouse.click(700, 300);
	await expect(menu).toHaveCount(0);
	await page.reload();
	await expect(back).toContainText('localhost');
	await expect(view.locator('[data-st]')).toHaveText('TTY active', { timeout: 15_000 });

	// Back to the local tabs, which work as before.
	await back.click();
	await menu.locator('[data-machine-item="local"]').click();
	await expect(page.locator('[data-remote-view]')).toBeHidden();
	await typeInTerminal(page, 'echo still-local');
	await expect(terminalText(page)).toContainText('still-local');

	// Another tab of the server ends while its page is hidden: counted here.
	const frame = page.frames().find((f) => f.url().startsWith('http://localhost:') && f.parentFrame())!;
	await frame.evaluate(() => (document.querySelector('[data-newb]') as HTMLElement).click());
	// Whichever of these the server's system has.
	await view.locator('[data-sh="shell"], [data-sh="powershell"]').first().dispatchEvent('click');
	await expect(view.locator('[data-id]')).toHaveCount(2);
	// Its shell must be there before it can be told something.
	await expect(view.locator('.pane.act .xterm-rows')).toContainText(/[$>#]/, { timeout: 15_000 });
	await frame.evaluate(() => {
		const area = document.querySelector('.pane.act textarea') as HTMLTextAreaElement;
		const data = new DataTransfer();
		data.setData('text/plain', 'sleep 2; exit');
		area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
		// Enter as its own key: bash takes a line break inside a paste as text and does not run it.
		area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
	});
	await frame.evaluate(() => (document.querySelector('[data-id]') as HTMLElement).click());
	await expect(switcher.locator('[data-machine-dot="done"]')).toBeVisible({ timeout: 15_000 });
	await expect(page).toHaveTitle(/^\(1\)/);
	await switcher.click();
	await expect(menu.locator('[data-machine-item]').nth(1).locator('[data-machine-dot="done"]')).toBeVisible();
	await shot(page, 'menu-dot');

	// Both ways from the menu into the settings.
	await menu.locator('[data-machine-add]').click();
	await expect(page.locator('[data-remote-url]')).toBeFocused();
	await shot(page, 'settings');
	await page.locator('[data-cat=look]').click();
	await switcher.click();
	await menu.locator('[data-machine-manage]').click();
	await expect(page.locator('[data-linked]')).toBeVisible();

	// A narrow sidebar.
	await saveSettings(request, { consoleSideW: '190px' });
	await page.goto('/');
	await switcher.click();
	await shot(page, 'narrow');
	await page.keyboard.press('Escape');
	await saveSettings(request, { consoleSideW: null });

	// A second server: its own page, beside the first.
	await pair(page, there, SECOND);
	await there.close();
	await page.goto('/');
	// The hidden pages of the servers load, and focus their terminals: the keys stay here.
	await expect(page.locator('[data-remote-view] iframe')).toHaveCount(2);
	for (let i = 0; i < 2; i++) await expect(page.locator('[data-remote-view] iframe').nth(i).contentFrame().locator('[data-st]')).toHaveText('TTY active', { timeout: 15_000 });
	await expect(page.locator('.pane.act textarea')).toBeFocused();
	await switcher.click();
	await expect(menu.locator('[data-machine-item]')).toHaveCount(3);
	await menu.locator('[data-machine-item]').nth(2).click();
	await expect(back).toContainText(new URL(SECOND).host);
	const frames = page.locator('[data-remote-view] iframe');
	await expect(frames).toHaveCount(2);
	await expect(frames.nth(0)).toBeHidden();
	await expect(frames.nth(1)).toBeVisible();
	await expect(frames.nth(1).contentFrame().locator('[data-st]')).toHaveText('TTY active', { timeout: 15_000 });
	await back.click();
	await shot(page, 'two-servers');
	await menu.locator('[data-machine-item]').nth(1).click();
	await expect(frames.nth(0)).toBeVisible();
	await expect(frames.nth(1)).toBeHidden();

	// Removing the one shown leads back here; the other stays.
	await back.click();
	await menu.locator('[data-machine-manage]').click();
	await expect(page.locator('[data-linked]')).toHaveCount(2);
	await shot(page, 'settings-two');
	await page.locator('[data-remote-forget]').first().click();
	await page.locator('[data-confirm-ok]').click();
	await expect(page.locator('[data-linked]')).toHaveCount(1);
	await expect(frames).toHaveCount(1);
	await page.locator('[data-remote-forget]').click();
	await page.locator('[data-confirm-ok]').click();
	await expect(page.locator('[data-linked]')).toHaveCount(0);
	await expect(page.locator('[data-remote-view]')).toHaveCount(0);
	await expect(switcher).toContainText('This computer');
});
