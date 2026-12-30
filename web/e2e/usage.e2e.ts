import { expect, test } from '@playwright/test';

test('the usage opens with no CLI picked, pointing at one shows its card', async ({ page }) => {
	const limit = { plan: 'Pro', at: Date.now(), windows: [{ id: 'week', pct: 40, resetsAt: 0 }] };
	await page.route('**/api/limits*', (route) => route.fulfill({ json: { copilot: limit, claude: { ...limit, windows: [{ id: '5h', pct: 10, resetsAt: 0 }] } } }));
	await page.goto('/');
	await page.locator('[data-usage-open]').click();
	const panel = page.locator('[data-limits]');
	await expect(panel.locator('button[data-k=copilot]').first()).toBeVisible();
	await expect(panel.locator('[data-limit-card]')).toHaveCount(0);
	await panel.locator('button[data-k=claude]').first().hover();
	await expect(panel.locator('[data-limit-card=claude]')).toBeVisible();
});
