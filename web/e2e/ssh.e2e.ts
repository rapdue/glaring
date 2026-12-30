import { expect, test } from '@playwright/test';

// Adding a machine over SSH. The test server has no ssh program (playwright.config.ts): the whole
// connection is covered by test/ssh-link.test.js.
test('add a machine via SSH: from the switcher, refused input, the error and removing it', async ({ page }) => {
	await page.goto('/');
	await page.locator('[data-machine]').click();
	await page.locator('[data-machine-add-ssh]').click();
	const target = page.locator('[data-ssh-target]');
	await expect(target).toBeFocused();

	await target.fill('-oProxyCommand=calc');
	await page.locator('[data-ssh-connect]').click();
	await expect(page.locator('[data-ssh-add] [role=alert]')).toContainText('user@host');
	await expect(page.locator('[data-server]')).toHaveCount(0);

	await target.fill('me@box.invalid');
	await page.locator('[data-ssh-connect]').click();
	await expect(page.locator('[data-ssh-status=error]')).toContainText('No ssh program');
	await expect(page.locator('[data-server] [data-remote-reconnect]')).toBeVisible();

	await page.locator('[data-server] [data-remote-forget]').click();
	await page.locator('[data-confirm-ok]').click();
	await expect(page.locator('[data-server]')).toHaveCount(0);
});
