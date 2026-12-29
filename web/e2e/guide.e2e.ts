import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { tempDir } from './helpers';

// The setup guide, on servers of its own: everywhere else the tests start with it done.
const PORT = (Number(process.env.E2E_PORT) || 4469) + 5;
const URL = `http://localhost:${PORT}`;
const root = path.join(process.cwd(), '..');
let server: ChildProcess | undefined;

test.use({ baseURL: URL });

async function start(data: string) {
	// Its own home folder too: "always add hooks" must not write into the real configuration.
	const env = { ...process.env, PORT: String(PORT), GLARING_ID: 'e2e-guide', GLARING_DATA: data, HOME: data, USERPROFILE: data,
		CLAUDE_CONFIG_DIR: path.join(data, 'claude'), CODEX_HOME: path.join(data, 'codex'), COPILOT_HOME: path.join(data, 'copilot') };
	server = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
	await new Promise<void>((resolve) => server!.stdout!.on('data', (d) => String(d).includes('Glaring: http') && resolve()));
}
test.afterEach(async () => {
	if (!server) return;
	const gone = new Promise((resolve) => server!.once('exit', resolve));
	server.kill();
	server = undefined;
	await gone;
});

const saved = async (page: Page): Promise<Record<string, string | undefined>> => (await (await page.request.get('/api/settings')).json()).settings;
/** No AI CLI installed, and an install command that does nothing. */
async function noClis(page: Page) {
	await page.route('**/api/shells*', (r) => r.fulfill({ json: [{ id: 'pwsh', name: 'PowerShell (pwsh)', icon: '>_' }] }));
	await page.route('**/api/aiclis*', (r) => r.fulfill({ json: [{ cmd: 'claude', name: 'Claude Code', url: 'https://code.claude.com', install: 'echo guide-install', installed: false, main: true }] }));
}

test('a new installation walks through the guide; an install waits and is resumed', async ({ page }) => {
	await start(tempDir('guide'));
	await noClis(page);
	await page.goto('/');
	const guide = page.locator('[data-guide]');
	await expect(guide).toHaveAttribute('data-guide', 'look');

	await page.locator('[data-guide-lang]').selectOption('de');
	await expect(guide.locator('h2')).toHaveText('Aussehen');
	await page.locator('[data-guide-lang]').selectOption('en');
	await page.locator('[data-guide-next]').focus();
	await page.keyboard.press('Enter');
	await expect(guide).toHaveAttribute('data-guide', 'ai');

	// Installing moves the guide out of the way; a reload keeps it there.
	await page.locator('[data-inst=claude]').click();
	await expect(guide).toHaveCount(0);
	await expect(page.locator('.pane.act .xterm-rows')).toContainText('echo guide-install');
	await page.reload();
	await expect(page.locator('[data-guide-mini]')).toBeVisible();
	await page.locator('[data-guide-resume]').click();
	await expect(guide).toHaveAttribute('data-guide', 'ai');
	await page.locator('[data-guide-next]').click();

	// The recommendation is preselected, and written only on "Continue".
	await expect(guide).toHaveAttribute('data-guide', 'status');
	await expect(page.locator('[data-guide-hooks] input[value="1"]')).toBeChecked();
	await page.locator('[data-guide-skip]').click();
	await expect(guide).toHaveAttribute('data-guide', 'folder');
	expect((await saved(page)).agentHooks).toBeUndefined();
	await page.locator('[data-guide-back]').click();
	await page.locator('[data-guide-next]').click();
	await expect.poll(async () => (await saved(page)).agentHooks).toBe('1');

	const folder = tempDir('guide-home');
	await page.locator('[data-guide-folder]').fill(folder);
	await page.locator('[data-guide-folder]').press('Enter');
	await expect(guide).toHaveCount(0);
	await expect.poll(async () => (await saved(page)).setupGuide).toBe('done');
	expect((await saved(page)).homeDir).toBe(folder);

	await page.reload();
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	await expect(guide).toHaveCount(0);

	// The settings start it again.
	await page.goto('/settings');
	await page.locator('[data-cat=general]').click();
	await page.locator('[data-set=guide]').click();
	await expect(guide).toHaveAttribute('data-guide', 'look');
	await page.keyboard.press('Escape');
	await expect(guide).toHaveCount(0);
	await expect(page).toHaveURL(/\/settings$/);
});

test('closing the guide writes nothing but that it is done; it fits a small window', async ({ page }) => {
	await start(tempDir('guide-close'));
	await page.setViewportSize({ width: 420, height: 520 });
	await page.goto('/');
	await expect(page.locator('[data-guide]')).toBeVisible();
	for (const step of ['look', 'ai', 'status', 'folder']) {
		await page.locator(`[data-guide-step=${step}]`).click();
		await expect(page.locator('[data-guide-next]')).toBeInViewport();
	}
	await page.keyboard.press('Escape');
	await expect(page.locator('[data-guide]')).toHaveCount(0);
	await expect.poll(async () => (await saved(page)).setupGuide).toBe('done');
	const s = await saved(page);
	expect([s.agentHooks, s.homeDir, s.shellStart, s.consoleNotify]).toEqual([undefined, undefined, undefined, undefined]);
});

test('no guide for a database that was there before', async ({ page }) => {
	const data = tempDir('guide-old');
	// As an earlier version left it: the tables, but not marked as a new installation.
	execFileSync(process.execPath, ['-e', `const { DatabaseSync } = require('node:sqlite'); new DatabaseSync(${JSON.stringify(path.join(data, 'glaring.db'))}).exec('create table meta (key text primary key, value text)')`]);
	await start(data);
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	await expect(page.locator('[data-guide]')).toHaveCount(0);
});
