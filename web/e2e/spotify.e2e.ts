import { expect, test } from '@playwright/test';

// Spotify itself is not reached: the server's two addresses for it are answered here.
test('once connected, the sidebar shows what plays and sends commands', async ({ page }) => {
	const sent: unknown[] = [];
	let loggedIn = false;
	await page.route('**/api/spotify', (route) =>
		route.fulfill({
			json: {
				clientId: 'a'.repeat(32), loggedIn, redirect: 'http://127.0.0.1:4455/spotify/callback',
				...(loggedIn && { player: { playing: true, title: 'Test Song', artist: 'Test Artist', image: '', progress: 30000, duration: 200000, device: 'd', volume: 50 }, devices: [{ id: 'd', name: 'Desk' }] })
			}
		})
	);
	await page.route('**/api/spotifyact', (route) => (sent.push(route.request().postDataJSON()), route.fulfill({ json: { ok: true } })));
	await page.goto('/');
	await expect(page.locator('[data-usage]')).toBeVisible();
	await expect(page.locator('[data-spotify]')).toHaveCount(0);

	loggedIn = true;
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
	const box = page.locator('[data-spotify]');
	await expect(box).toContainText('Test Song');
	await box.getByRole('button', { name: 'Pause' }).click();
	await box.getByRole('button', { name: 'Next track' }).click();
	await expect.poll(() => sent).toEqual([{ op: 'pause' }, { op: 'next' }]);
	await box.locator('[data-spotify-open]').click();
	await expect(page.locator('[data-spotify-more]')).toContainText('Desk');
	await page.screenshot({ path: process.env.SPOTIFY_SHOT || 'test-results/spotify.png' });
});
