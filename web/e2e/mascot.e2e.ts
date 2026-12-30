import { expect, test, type Locator, type Page } from '@playwright/test';
import { saveSettings, tempDir } from './helpers';

const centre = async (l: Locator) => {
	const b = (await l.boundingBox())!;
	return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/** Chases her until she lets herself be caught, holds, and drags her to a spot. */
async function carry(page: Page, to: { x: number; y: number }) {
	const cat = page.locator('[data-mascot-cat]');
	await page.mouse.move(700, 300);
	for (let i = 0; i < 2; i++) {
		const at = await centre(cat);
		await page.mouse.move(at.x, at.y);
		await page.waitForTimeout(800);
	}
	const at = await centre(cat);
	await page.mouse.move(at.x, at.y);
	await page.mouse.down();
	await page.waitForTimeout(500);
	await page.mouse.move(to.x, to.y, { steps: 8 });
	await page.mouse.up();
}

test('the cat is carried into her basket, sleeps there, and is lifted out again', async ({ page, request }) => {
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, consolePages: null, consoleSecPage: null, homeDir: tempDir('home') });
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	const actor = page.locator('[data-mascot]');

	await carry(page, await centre(page.locator('[data-mascot-bed]')));
	await expect(actor).toHaveAttribute('data-napping', 'true');

	// Still asleep after a reload, and a click does not wake her.
	await page.reload();
	await expect(actor).toHaveAttribute('data-napping', 'true');
	await page.locator('[data-mascot-cat]').click();
	await expect(actor).toHaveAttribute('data-napping', 'true');
	await expect(page.locator('[data-mascot-bubble]')).toHaveCount(0);
	if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

	await carry(page, { x: 600, y: 300 });
	await expect(actor).not.toHaveAttribute('data-napping', 'true');
});
