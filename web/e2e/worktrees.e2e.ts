import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { demoRepo, saveSettings } from './helpers';

test('a worktree is created, shown inside its section and removed from the menu', async ({ page, request }) => {
	const repo = demoRepo();
	const dir = fs.realpathSync.native(repo.dir);
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, consolePages: null, consoleSecPage: null, consoleCol: null, homeDir: dir });
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	const section = page.locator('.grp');
	await expect(section.locator('[data-gv]')).toContainText('main');
	const badge = section.locator('[data-wt-badge]');
	await expect(badge).toHaveText('+');
	// Without a worktree the badge offers to make one.
	await badge.click();
	await page.locator('[data-wt-badge-new]').click();
	await expect(page.locator('[data-wt-dialog="wt-new"]')).toBeVisible();
	await page.keyboard.press('Escape');

	await section.locator('.gh').click({ button: 'right' });
	await page.screenshot({ path: 'test-results/worktree-menu.png' });
	await page.locator('[data-menu-rename]').click();
	await expect(section.locator('.gh input')).toBeFocused();
	await page.keyboard.insertText('My repo');
	await page.keyboard.press('Enter');
	await expect(section.locator('[data-gt]')).toHaveText('My repo');
	await section.locator('.gh').click({ button: 'right' });
	await page.locator('[data-wt-new]').click();
	await page.locator('[data-wt-input]').fill('feature/x');
	await page.screenshot({ path: 'test-results/worktree-new.png' });
	await page.locator('[data-wt-input]').press('Enter');

	const tree = section.locator('[data-worktree]');
	await expect(tree.locator('[data-wt-head]')).toContainText('feature/x');
	await expect(tree.locator('[data-id]')).toHaveCount(1);
	await expect(section).toHaveCount(1);
	await expect(badge).toHaveText('1');
	await expect(badge).toHaveAttribute('title', /feature\/x · .*feature-x/);
	await page.screenshot({ path: 'test-results/worktree.png' });
	const folder = path.join(dir + '.worktrees', 'feature-x');
	expect(fs.existsSync(folder)).toBe(true);

	await tree.locator('[data-wt-head]').click({ button: 'right' });
	await page.locator('[data-wt-remove]').click();
	await page.locator('[data-wt-remove]').click();
	await expect(tree).toHaveCount(0);
	await expect.poll(() => fs.existsSync(folder)).toBe(false);
	await expect(badge).toHaveText('+');

	// The branch stayed: open it again from the menu after adding the worktree outside of Glaring.
	repo.git('worktree', 'add', '-q', folder, 'feature/x');
	// Seen with the next refresh of the section (every 10 s), folded up as well.
	await expect(badge).toHaveText('1', { timeout: 15_000 });
	await section.locator('.gh').click();
	await expect(section.locator('[data-gv]')).toHaveCount(0);
	await expect(badge).toBeVisible();
	await section.locator('.gh').hover();
	await badge.hover();
	await page.screenshot({ path: 'test-results/worktree-badge-folded.png' });
	await section.locator('.gh').click();
	await page.screenshot({ path: 'test-results/worktree-badge.png' });
	// The badge lists the worktrees.
	await badge.click();
	await expect(page.locator('[data-wt-item]')).toHaveText('feature/x');
	await page.screenshot({ path: 'test-results/worktree-badge-menu.png' });
	await page.keyboard.press('Escape');
	await section.locator('.gh').click({ button: 'right' });
	await page.locator('[data-wt-open-menu]').click();
	await expect(page.locator('[data-wt-open]')).toHaveCount(2);
	await page.locator('[data-wt-input]').fill('feature');
	await page.screenshot({ path: 'test-results/worktree-open.png' });
	await page.locator('[data-wt-input]').press('Enter');
	await expect(section.locator('[data-worktree] [data-wt-head]')).toContainText('feature/x');
});
