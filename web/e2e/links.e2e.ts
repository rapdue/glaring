import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { saveSettings, tempDir, terminalText, typeInTerminal } from './helpers';

test('a URL in the output opens on click', async ({ page, request }) => {
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, consolePages: null, consoleSecPage: null, homeDir: tempDir('links') });
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	await page.evaluate(() => {
		window.open = (url) => ((document.body.dataset.opened = String(url)), null);
	});
	await typeInTerminal(page, 'echo https://example.invalid/page');
	// The line that is only the URL: the output, not the typed command.
	const link = terminalText(page).locator('span', { hasText: /^https:\/\/example\.invalid\/page\s*$/ }).last();
	await link.hover();
	await link.click();
	await expect(page.locator('body')).toHaveAttribute('data-opened', 'https://example.invalid/page');
});

test('a local file in the output opens in the editor on click', async ({ page, request }) => {
	const dir = fs.realpathSync.native(tempDir('paths'));
	fs.writeFileSync(path.join(dir, 'notes.txt'), '');
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, consolePages: null, consoleSecPage: null, homeDir: dir });
	let opened: unknown;
	// Not the real editor.
	await page.route('**/api/openeditor', (route) => ((opened = route.request().postDataJSON()), route.fulfill({ json: { ok: true } })));
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	await typeInTerminal(page, 'echo notes.txt:3');
	const link = terminalText(page).locator('span', { hasText: /^notes\.txt:3\s*$/ }).last();
	await link.hover();
	await expect(page.locator('.pane.act .xterm-screen')).toHaveClass(/xterm-cursor-pointer/);
	await link.click();
	// The shell may report the folder in another spelling than it was made in (8.3 names on Windows).
	await expect.poll(() => opened).toEqual({ path: expect.stringMatching(/hearth-e2e-paths-\w+[\\/]notes\.txt$/), line: 3 });
});
