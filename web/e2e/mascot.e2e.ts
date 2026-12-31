import { expect, test, type Locator, type Page } from '@playwright/test';
import { saveSettings, tempDir, typeInTerminal } from './helpers';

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

const at = async (page: Page) => (await page.locator('[data-mascot-cat]').boundingBox())!;
const approach = async (page: Page) => {
	const b = await at(page);
	await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2, { steps: 3 });
	await page.waitForTimeout(700);
	return Math.hypot((await at(page)).x - b.x, (await at(page)).y - b.y);
};

test('the cat still dodges after its bubble was closed', async ({ page, request }) => {
	test.setTimeout(60_000);
	await saveSettings(request, { mascotEnabled: '1', mascotMode: 'roam', mascotQuips: 'local' });
	await page.goto('/');
	await expect(page.locator('[data-mascot-cat]')).toBeVisible();
	await page.waitForTimeout(1500);
	expect(await approach(page)).toBeGreaterThan(20);
	// caught at the second try: poke her, then close what she says
	await page.waitForTimeout(1500);
	await page.locator('[data-mascot-cat]').click();
	const bubble = page.locator('[data-mascot-bubble]');
	await bubble.hover();
	await bubble.locator('button').first().click();
	await expect(bubble).toHaveCount(0);
	await page.mouse.move(700, 100);
	await page.waitForTimeout(11_000); // past the 10 s after which she dodges again
	expect(await approach(page)).toBeGreaterThan(20);
});

test('the cat goes to the tab that waits, and up to its page when another page is open', async ({ page, request }) => {
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, consolePages: null, consoleSecPage: null, consoleCol: null, mascotQuips: 'local', homeDir: tempDir('home') });
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	// The cat's basket position must not matter; a nap from another test would.
	await page.evaluate(() => localStorage.removeItem('glaringMascotSleepUntil'));
	await page.reload();
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	await typeInTerminal(page, `node -e "fetch(process.env.GLARING_HOOK_URL+'?tab='+process.env.GLARING_TAB+'&event=PermissionRequest',{method:'POST',headers:{'x-glaring-token':process.env.GLARING_HOOK_TOKEN}})"`);
	const row = page.locator('[data-side] [data-id]');
	await expect(row.locator('[data-needs]')).toBeVisible();
	// On its own page she speaks of the tab, not of the page.
	const title = (await row.locator('[data-title]').innerText()).trim();
	await expect(page.locator('[data-mascot-bubble]')).toContainText(title);
	await expect(page.locator('[data-mascot-bubble]')).not.toContainText('Main');
	const off = async (to: Locator) => Math.abs((await centre(page.locator('[data-mascot-cat]'))).y - (await centre(to)).y);
	await expect.poll(() => off(row)).toBeLessThan(12);
	if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-tab.png' });

	await page.locator('[data-page-add]').click();
	await page.keyboard.press('Enter');
	await expect(row).toHaveCount(0);
	// Away from the chip and from the sidebar, or she keeps out of the cursor's way.
	await page.mouse.move(900, 500);
	const chip = page.locator('[data-page-id]').filter({ has: page.locator('[data-page-dot=needs]') }).last();
	await expect.poll(() => off(chip), { timeout: 15_000 }).toBeLessThan(45);
	await expect.poll(async () => Math.abs((await centre(page.locator('[data-mascot-cat]'))).x - (await centre(chip)).x), { timeout: 15_000 }).toBeLessThan(12);
	await page.waitForTimeout(1500);
	if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-page.png' });
});

test('the basket stands above the boxes of the sidebar until moved, and the settings put it back', async ({ page, request }) => {
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, consolePages: null, consoleSecPage: null, homeDir: tempDir('home') });
	await page.goto('/');
	const bed = page.locator('[data-mascot-bed]');
	const gap = async () => (await page.locator('[data-side] [data-usage]').boundingBox())!.y - ((await bed.boundingBox())!.y + (await bed.boundingBox())!.height);
	await expect.poll(gap).toBeLessThan(6);
	const home = await centre(bed);

	await page.mouse.move(home.x, home.y);
	await page.mouse.down();
	await page.mouse.move(600, 300, { steps: 8 });
	await page.mouse.up();
	await page.reload();
	await expect.poll(async () => Math.round((await centre(bed)).x)).toBe(600);

	await page.locator('[data-nav="settings"]').click();
	await page.locator('[data-cat="look"]').click();
	await page.locator('[data-mascot-bed-reset]').click();
	await expect.poll(async () => Math.round((await centre(bed)).x)).toBe(Math.round(home.x));
});
