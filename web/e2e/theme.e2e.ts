import { expect, test } from '@playwright/test';
import { saveSettings, tempDir, terminalText, typeInTerminal } from './helpers';

test('a program cannot replace the theme of the terminal', async ({ page, request }) => {
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, consolePages: null, consoleSecPage: null, homeDir: tempDir('theme') });
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	const colors = () =>
		page.locator('.pane.act').evaluate((el) => [getComputedStyle(el.querySelector('.xterm-viewport')!).backgroundColor, getComputedStyle(el.querySelector('.xterm-rows')!).color]);
	const before = await colors();
	// The prompt: > on Windows, $ or # elsewhere.
	await expect(terminalText(page)).toContainText(/[>$#]/, { timeout: 15000 });
	// As Copilot's "github" theme does: set text and background colour (OSC 10 and 11).
	await typeInTerminal(page, `node -e "process.stdout.write('\\x1b]10;#00ff00\\x07\\x1b]11;#ff0000\\x07'); console.log('set-'+(40+2))"`);
	await expect(terminalText(page)).toContainText('set-42');
	await page.waitForTimeout(500);
	expect(await colors()).toEqual(before);
});
