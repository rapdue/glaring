import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { saveSettings, tempDir, terminalText, typeInTerminal } from './helpers';

// The local server of the tests pairs with a second one that has a passkey login.
const PORT = (Number(process.env.E2E_PORT) || 4469) + 3;
const SERVER = `http://localhost:${PORT}`;
const data = tempDir('paired');
const env = { ...process.env, PORT: String(PORT), GLARING_PUBLIC_URL: SERVER, GLARING_ID: 'e2e-paired', GLARING_DATA: data,
	CLAUDE_CONFIG_DIR: path.join(data, 'claude'), CODEX_HOME: path.join(data, 'codex'), COPILOT_HOME: path.join(data, 'copilot') };
const root = path.join(process.cwd(), '..');
let server: ChildProcess;

test.beforeAll(async () => {
	execFileSync(process.execPath, ['web/e2e/seed.cjs', data], { cwd: root });
	server = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
	await new Promise<void>((resolve) => server.stdout!.on('data', (d) => String(d).includes('Glaring: http') && resolve()));
});
test.afterAll(() => void server.kill());

test('pair with a server, work in its terminal, hear of it, and remove it', async ({ page, context, request }) => {
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, lang: null, consolePages: null, consoleSecPage: null, homeDir: tempDir('home') });

	// The server: a passkey, registered with a virtual device.
	const there = await context.newPage();
	const cdp = await context.newCDPSession(there);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
	});
	await there.goto(execFileSync(process.execPath, ['server.js', 'setup-link'], { cwd: root, env, encoding: 'utf8' }).match(/http\S+/)![0]);
	await there.locator('[data-register]').click();
	await expect(there.locator('[data-st]')).toHaveText('TTY active');

	// Here: ask for the pairing; there: enter the code.
	await page.goto('/settings');
	await page.locator('[data-cat=access]').click();
	await page.locator('[data-remote-url]').fill(SERVER);
	await page.locator('[data-remote-connect]').click();
	const code = (await page.locator('[data-remote-code]').textContent())!;
	await there.goto(SERVER + '/pair');
	await there.locator('[data-pair-code]').fill(code);
	await there.locator('[data-pair-approve]').click();
	await expect(there.locator('[data-pair-done]')).toBeVisible();
	await expect(page.locator('[data-linked]')).toContainText('localhost', { timeout: 15_000 });
	await expect(page.locator('[data-remote-forget]')).toBeVisible();
	await there.close();

	// The server's page: its tabs, through the proxy.
	await page.goto('/');
	await page.locator('[data-page-server]').click();
	const view = page.frameLocator('[data-remote-view] iframe');
	await expect(view.locator('[data-st]')).toHaveText('TTY active', { timeout: 15_000 });
	await view.locator('.pane.act textarea').focus();
	await page.keyboard.insertText('echo on-the-server-$((40+2))');
	await page.keyboard.press('Enter');
	await expect(view.locator('.pane.act .xterm-rows')).toContainText('on-the-server-42');
	if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, 'server-page.png') });

	// Back to the local tabs, which work as before.
	await page.locator('[data-remote-back]').click();
	await expect(page.locator('[data-remote-view]')).toBeHidden();
	await typeInTerminal(page, 'echo still-local');
	await expect(terminalText(page)).toContainText('still-local');

	// Another tab of the server ends while its page is hidden: counted here.
	const frame = page.frames().find((f) => f.url().startsWith('http://localhost:') && f.parentFrame())!;
	await frame.evaluate(() => (document.querySelector('[data-newb]') as HTMLElement).click());
	await view.locator('[data-sh="shell"]').dispatchEvent('click');
	await expect(view.locator('[data-id]')).toHaveCount(2);
	await frame.evaluate(() => {
		const area = document.querySelector('.pane.act textarea') as HTMLTextAreaElement;
		const data = new DataTransfer();
		data.setData('text/plain', 'sleep 2; exit\r');
		area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
	});
	await frame.evaluate(() => (document.querySelector('[data-id]') as HTMLElement).click());
	await expect(page.locator('[data-page-server] [data-page-dot="done"]')).toBeVisible({ timeout: 15_000 });
	await expect(page).toHaveTitle(/^\(1\)/);
	if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, 'local.png') });

	await page.goto('/settings');
	await page.locator('[data-cat=access]').click();
	page.once('dialog', (d) => d.accept());
	await page.locator('[data-remote-forget]').click();
	await expect(page.locator('[data-remote-url]')).toBeVisible();
	await expect(page.locator('[data-remote-view]')).toHaveCount(0);
});
