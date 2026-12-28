import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { saveSettings, tempDir, typeInTerminal } from './helpers';

test('a hidden terminal is not drawn, and is up to date when shown again', async ({ page, request }) => {
	const dir = tempDir('hidden');
	const script = path.join(dir, 'lines.cjs');
	fs.writeFileSync(script, `let n = 0; const t = setInterval(() => { console.log('line ' + ++n); if (n === 100) { clearInterval(t); console.log('ALL_DONE'); } }, 30);`);
	const shell = process.platform === 'win32' ? 'cmd' : 'shell';
	const tabs = ['one', 'two'].map((id) => ({ id, cwd: dir, shell, title: id }));
	await saveSettings(request, { 'consoleTabs@e2e': JSON.stringify(tabs), consoleSecs: null, consolePages: null, consoleSecPage: null });
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	await typeInTerminal(page, `node "${script}"`);
	const first = page.locator('.pane[data-tab="one"] .xterm-rows');
	await expect(first).toContainText('line 3');
	await page.locator('[data-id="two"]').click();
	// Long enough for the output to scroll, and for xterm to have noticed that the pane is hidden.
	await page.waitForTimeout(1000);
	const changes = await first.evaluate(
		(rows) =>
			new Promise<number>((resolve) => {
				let n = 0;
				const seen = new MutationObserver((m) => (n += m.length));
				seen.observe(rows, { subtree: true, childList: true, characterData: true });
				setTimeout(() => (seen.disconnect(), resolve(n)), 1500);
			})
	);
	expect(changes).toBe(0);
	await page.waitForTimeout(1500);
	await page.locator('[data-id="one"]').click();
	await expect(first).toContainText('ALL_DONE');
});
