import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { demoRepo, saveSettings, tempDir } from './helpers';

test.beforeEach(async ({ request }) => {
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, homeDir: tempDir('home') });
});

test('git view: diff, stage, commit and auto-refresh', async ({ page }) => {
	const { dir, git } = demoRepo();
	await page.goto('/?git=' + encodeURIComponent(dir));
	const file = page.locator('[data-zone=u] [data-file="README.md"]');
	await expect(file).toBeVisible();
	await expect(page.locator('[data-detail]')).toContainText('second');

	await file.hover();
	await file.getByRole('button', { name: '+' }).click();
	await expect(page.locator('[data-zone=s] [data-file="README.md"]')).toBeVisible();

	await page.locator('[data-changes] > button', { hasText: /commit/i }).click();
	await page.locator('[data-changes] textarea').fill('Second commit');
	await page.locator('[data-commit]').click();
	await expect(page.locator('[data-graph] [data-h]').first()).toContainText('Second commit');

	// A change made outside Glaring shows up by itself.
	fs.writeFileSync(path.join(dir, 'new.txt'), 'x\n');
	await expect(page.locator('[data-zone=u] [data-file="new.txt"]')).toBeVisible({ timeout: 10_000 });
	git('status');
});

test('git view: a repository inside the repository shows a note, not an error', async ({ page }) => {
	const { dir, git } = demoRepo();
	git('init', '-q', path.join(dir, 'nested'));
	fs.writeFileSync(path.join(dir, 'nested', 'a.txt'), 'x\n');
	await page.goto('/?git=' + encodeURIComponent(dir));
	await page.locator('[data-zone=u] [data-file="nested/"]').click();
	await expect(page.locator('[data-detail]')).toContainText('folder with its own git repository');
});

test('/git?repo= opens the git view in the console', async ({ page }) => {
	const { dir } = demoRepo();
	await page.goto('/git?repo=' + encodeURIComponent(dir));
	await expect(page).toHaveURL(/\/\?git=/);
	await expect(page.locator('[data-main=git]')).toBeVisible();
});

test('folders view: green only once a commit made elsewhere is committed and pushed', async ({ page }) => {
	const { dir, git } = demoRepo(tempDir('folders'));
	const remote = tempDir('remote');
	git('init', '-q', '--bare', remote);
	git('remote', 'add', 'origin', remote);
	git('push', '-q', '-u', 'origin', 'main');
	await page.goto('/folders');
	const input = page.locator('[data-page=folders] input');
	await input.fill(path.dirname(dir));
	await input.press('Enter');
	const row = page.locator(`[data-page=folders] [data-path$="${path.basename(dir)}"]`);
	await expect(row).toHaveClass(/text-repo/);

	git('commit', '-q', '-am', 'Second commit');
	await expect(row).toContainText('↑1', { timeout: 15_000 });
	await expect(row).toHaveClass(/text-repo/);

	git('push', '-q');
	await expect(row).toHaveClass(/text-ok/, { timeout: 15_000 });
});

test('a repo clicked in the folders view opens the git view without adding a section', async ({ page }) => {
	const { dir } = demoRepo(tempDir('folders'));
	await page.goto('/folders');
	const input = page.locator('[data-page=folders] input');
	await input.fill(path.dirname(dir));
	await input.press('Enter');
	await expect(page.locator('[data-page=folders] [data-repo]')).not.toHaveCount(0);
	const sections = await page.locator('.grp').count();
	await page.locator(`[data-page=folders] [data-path$="${path.basename(dir)}"]`).click();
	await expect(page.locator('[data-main=git]')).toBeVisible();
	await expect(page.locator('.grp')).toHaveCount(sections);
});

test('git view: a fetch that hangs says so and can be cancelled', async ({ page }) => {
	const { dir, git } = demoRepo();
	// A remote that accepts and never answers, like a sign-in nobody completes.
	let open = 0;
	const server = net.createServer((s) => {
		open++;
		s.on('error', () => {});
		s.on('close', () => open--);
		s.resume();
	});
	await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
	try {
		git('remote', 'add', 'origin', `http://127.0.0.1:${(server.address() as net.AddressInfo).port}/slow.git`);
		// The buttons are there for a branch with an upstream only.
		git('update-ref', 'refs/remotes/origin/main', 'HEAD');
		git('branch', '--set-upstream-to=origin/main');
		await page.goto('/?git=' + encodeURIComponent(dir));
		await page.getByRole('button', { name: /^Git operations/ }).click();
		await page.locator('[data-op=fetch]').click();
		await expect(page.locator('[data-git-slow]')).toBeVisible({ timeout: 15_000 });
		expect(open).toBeGreaterThan(0);
		await page.locator('[data-git-cancel]').click();
		await expect(page.locator('[data-git-slow]')).toBeHidden();
		await expect(page.locator('[data-gitview] pre').filter({ hasText: 'git fetch' })).toContainText('Cancelled.');
		await expect(page.locator('[data-op=fetch]')).toBeEnabled();
		// git's helper processes are gone too: nothing holds the connection any more.
		await expect.poll(() => open).toBe(0);
	} finally {
		server.close();
	}
});
