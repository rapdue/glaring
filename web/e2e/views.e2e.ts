import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { demoRepo, saveSettings } from './helpers';

test('the header buttons open files and changes, again goes back to the terminal', async ({ page, request }) => {
	const { dir } = demoRepo();
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, consolePages: null, consoleSecPage: null, homeDir: dir });
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	const main = page.locator('[data-main]');

	let revealed: unknown;
	// Not the real file manager.
	await page.route('**/api/reveal', (route) => ((revealed = route.request().postDataJSON()), route.fulfill({ json: { ok: true } })));
	await page.locator('header [data-reveal]').click();
	await expect.poll(() => revealed).toEqual({ path: dir });

	await page.locator('[data-show-files]').click();
	await expect(page.locator('[data-filesview] [data-fe="README.md"]')).toBeVisible();
	await page.screenshot({ path: 'test-results/view-files.png' });

	// More than one part (8 MB each); the second time next to the first.
	const file = { name: 'big.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(9 * 1024 * 1024, 7) };
	await page.locator('[data-upload-input]').setInputFiles(file);
	await expect(page.locator('[data-filesview] [data-fe="big.bin"]')).toBeVisible();
	await page.locator('[data-upload-input]').setInputFiles(file);
	await expect(page.locator('[data-filesview] [data-fe="big (2).bin"]')).toBeVisible();
	expect(fs.statSync(path.join(dir, 'big.bin')).size).toBe(file.buffer.length);

	await page.locator('[data-show-changes]').click();
	await expect(page.locator('[data-gitview] [data-file="README.md"]')).toBeVisible();
	await page.screenshot({ path: 'test-results/view-changes.png' });

	await page.locator('[data-show-changes]').click();
	await expect(main).toHaveAttribute('data-main', 'term');
});
