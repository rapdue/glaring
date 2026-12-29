import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { tempDir } from './helpers';

// A server with passkey login, on its own port: the browser gets a virtual passkey device.
const PORT = (Number(process.env.E2E_PORT) || 4469) + 2;
const URL = `http://localhost:${PORT}`;
const data = tempDir('remote');
const env = { ...process.env, PORT: String(PORT), GLARING_PUBLIC_URL: URL, GLARING_ID: 'e2e-remote', GLARING_DATA: data,
	CLAUDE_CONFIG_DIR: path.join(data, 'claude'), CODEX_HOME: path.join(data, 'codex'), COPILOT_HOME: path.join(data, 'copilot') };
const root = path.join(process.cwd(), '..');
let server: ChildProcess;

test.use({ baseURL: URL });

test.beforeAll(async () => {
	execFileSync(process.execPath, ['web/e2e/seed.cjs', data], { cwd: root });
	server = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
	await new Promise<void>((resolve) => server.stdout!.on('data', (d) => String(d).includes('Glaring: http') && resolve()));
});
test.afterAll(() => void server.kill());

test('setup link, passkey login, devices and logout', async ({ page }) => {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
	});

	await page.goto('/');
	await expect(page).toHaveURL(URL + '/login');
	await page.goto('/setup#nonsense');
	await expect(page.locator('[data-setup-invalid]')).toBeVisible();

	const link = execFileSync(process.execPath, ['server.js', 'setup-link'], { cwd: root, env, encoding: 'utf8' }).match(/http\S+/)![0];
	await page.goto('about:blank');
	await page.goto(link);
	await page.locator('[data-passkey-name]').fill('Test key');
	await page.locator('[data-register]').click();
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	// No desktop on the server's side.
	await expect(page.locator('[data-reveal]').first()).toBeHidden();
	if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, 'app.png') });

	await page.goto('/settings');
	await page.locator('[data-cat=access]').click();
	await expect(page.locator('[data-passkey]')).toContainText('Test key');
	await expect(page.locator('[data-session]')).toHaveCount(1);
	await page.locator('[data-devices]').scrollIntoViewIfNeeded();
	if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, 'settings.png') });

	await page.locator('[data-logout]').click();
	await expect(page).toHaveURL(URL + '/login');
	if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, 'login.png') });
	await page.goto('/settings');
	await expect(page).toHaveURL(URL + '/login');

	await page.locator('[data-login]').click();
	await expect(page.locator('[data-st]')).toHaveText('TTY active');

	// A login that ends elsewhere leads this window back to the login page.
	await page.context().clearCookies();
	await expect(page).toHaveURL(URL + '/login', { timeout: 15_000 });
});
