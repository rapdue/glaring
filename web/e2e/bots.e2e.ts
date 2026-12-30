import { expect, test } from '@playwright/test';
import { demoRepo, saveSettings, terminalText } from './helpers';

test('a bot is made, edited, started as a tab and deleted', async ({ page, request }) => {
	const { dir } = demoRepo();
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, consolePages: null, consoleSecPage: null, homeDir: dir, agentHooks: '0', bots: null });
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');

	await page.locator('[data-nav="bots"]').click();
	await page.locator('[data-bot-new]').click();
	await page.locator('[data-bot-save]').click();
	await expect(page.locator('[data-bot-err]')).toContainText('name');
	await page.locator('[data-bot-name]').fill('Reviewer');
	await page.locator('[data-bot-rights]').selectOption('read');
	await page.locator('[data-bot-instruction]').fill('Review the changes');
	await page.locator('[data-bot-skill-new]').click();
	await page.locator('[data-bot-skill-name]').fill('style');
	await page.locator('[data-bot-skill-text]').fill('Short sentences');
	await page.locator('[data-bot-skill-save]').click();
	await expect(page.getByRole('checkbox', { name: 'style' })).toBeChecked();
	await page.screenshot({ path: 'test-results/bot-edit.png' });
	await page.locator('[data-bot-save]').click();
	await expect(page.locator('[data-bot="Reviewer"]')).toBeVisible();
	await page.screenshot({ path: 'test-results/bot-list.png' });

	// Not a real AI CLI: a run the server does not know opens a plain shell that says so.
	let sent: unknown;
	await page.route('**/api/botstart', (route) => ((sent = route.request().postDataJSON()), route.fulfill({ json: { cwd: dir, shell: 'claude', title: 'Reviewer', task: '000000000000000000000000' } })));
	await page.locator('[data-bot="Reviewer"] [data-bot-start]').click();
	await page.locator('[data-bot-note]').fill('Today only');
	await page.locator('[data-bot-go]').click();
	await expect(terminalText(page)).toContainText('the run of this bot is gone');
	expect(sent).toMatchObject({ note: 'Today only' });

	// A template fills the form; a schedule shows in the list; the run button of a tab offers the bots.
	await page.locator('[data-nav="bots"]').click();
	await page.locator('[data-bot-new]').click();
	await page.locator('[data-bot-template]').selectOption('pr');
	await expect(page.locator('[data-bot-rights]')).toHaveValue('read');
	await expect(page.locator('[data-bot-starts]')).toHaveValue('pr');
	await page.locator('[data-bot-template]').selectOption('daily');
	await page.locator('[data-bot-time]').fill('07:30');
	await page.locator('[data-bot-save]').click();
	await expect(page.locator('[data-bot="Morning report"]')).toContainText('07:30');
	await page.locator('[data-nav="bots"]').click();
	const tab = page.locator('[data-id]').filter({ hasText: 'Reviewer' });
	await tab.hover();
	await tab.locator('[data-hand-over]').click();
	await page.locator('[data-hand="Reviewer"]').click();
	await expect.poll(() => sent).toMatchObject({ handover: true });

	await page.locator('[data-nav="bots"]').click();
	await page.locator('[data-bot="Reviewer"] [data-bot-edit]').click();
	await page.locator('[data-bot-dialog] button', { hasText: 'Delete' }).last().click();
	await page.locator('[data-confirm-ok]').click();
	await expect(page.locator('[data-bot="Reviewer"]')).toHaveCount(0);
});
