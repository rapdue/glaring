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
	await page.screenshot({ path: 'test-results/worktree.png' });
	const folder = path.join(dir + '.worktrees', 'feature-x');
	expect(fs.existsSync(folder)).toBe(true);

	await tree.locator('[data-wt-head]').click({ button: 'right' });
	await page.locator('[data-wt-remove]').click();
	await page.locator('[data-wt-remove]').click();
	await expect(tree).toHaveCount(0);
	await expect.poll(() => fs.existsSync(folder)).toBe(false);

	// The branch stayed: open it again from the menu after adding the worktree outside of Glaring.
	repo.git('worktree', 'add', '-q', folder, 'feature/x');
	await section.locator('.gh').click({ button: 'right' });
	await page.locator('[data-wt-open-menu]').click();
	await expect(page.locator('[data-wt-open]')).toHaveCount(2);
	await page.locator('[data-wt-input]').fill('feature');
	await page.screenshot({ path: 'test-results/worktree-open.png' });
	await page.locator('[data-wt-input]').press('Enter');
	await expect(section.locator('[data-worktree] [data-wt-head]')).toContainText('feature/x');
});
