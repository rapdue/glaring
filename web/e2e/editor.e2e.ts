import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { saveSettings, tempDir } from './helpers';

test('a file is edited in colour, keeps its edit while a terminal is shown, and saves', async ({ page, request }) => {
	const dir = tempDir('editor');
	const file = path.join(dir, 'app.js');
	fs.writeFileSync(file, "// greet\r\nconst name = 'Zürich';\r\n");
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, consolePages: null, consoleSecPage: null, homeDir: dir, theme: 'macchiato' });
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	await page.locator('[data-show-files]').click();
	await page.locator('[data-fe="app.js"]').click();

	const content = page.locator('[data-editor] .cm-content');
	await expect(content).toContainText('Zürich');
	// Coloured: the string is not the colour of plain text.
	const colorOf = (text: string) => content.getByText(text).first().evaluate((el) => getComputedStyle(el).color);
	await expect.poll(async () => (await colorOf("'Zürich'")) !== (await colorOf('name'))).toBe(true);

	await content.click();
	await page.keyboard.press('Control+End');
	await page.keyboard.type('done();');
	await expect(page.locator('[data-fe="app.js"] [data-unsaved]')).toBeVisible();
	await page.screenshot({ path: 'test-results/editor.png' });

	// The terminal and back: the edit is still there.
	await page.locator('[data-show-files]').click();
	await page.locator('[data-show-files]').click();
	await page.locator('[data-fe="app.js"]').click();
	await expect(content).toContainText('done();');

	await content.click();
	await page.keyboard.press('Control+s');
	await expect(page.locator('[data-editor-bar]')).toHaveCount(0);
	expect(fs.readFileSync(file, 'utf8')).toBe("// greet\r\nconst name = 'Zürich';\r\ndone();");

	// Changed by someone else meanwhile: nothing is overwritten without asking.
	await content.click();
	await page.keyboard.type('x');
	fs.writeFileSync(file, 'theirs\n');
	await page.keyboard.press('Control+s');
	await expect(page.locator('[data-editor-bar]')).toContainText(/changed|geändert/);
	expect(fs.readFileSync(file, 'utf8')).toBe('theirs\n');
	await page.locator('[data-discard]').click();
	await expect(content).toContainText('theirs');
});
