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
