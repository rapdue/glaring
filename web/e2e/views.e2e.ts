import { expect, test } from '@playwright/test';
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

	await page.locator('[data-show-changes]').click();
	await expect(page.locator('[data-gitview] [data-file="README.md"]')).toBeVisible();
	await page.screenshot({ path: 'test-results/view-changes.png' });

	await page.locator('[data-show-changes]').click();
	await expect(main).toHaveAttribute('data-main', 'term');
});
