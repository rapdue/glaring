import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { saveSettings, tempDir, typeInTerminal } from './helpers';

/** Stands in for Claude Code: writes subagent logs like it, reports like its hooks do, keeps running. */
const FAKE_CLI = `const fs = require('fs'), path = require('path');
const session = '11111111-2222-3333-4444-' + String(Date.now()).slice(-12);
const project = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'demo');
const dir = path.join(project, session, 'subagents');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(project, session + '.jsonl'), '{}\\n');
const line = (type, content) => JSON.stringify({ type, timestamp: new Date().toISOString(), message: { role: type, content } }) + '\\n';
function agent(id, meta, text) {
	fs.writeFileSync(path.join(dir, 'agent-' + id + '.meta.json'), JSON.stringify(meta));
	fs.writeFileSync(path.join(dir, 'agent-' + id + '.jsonl'), text);
}
for (let i = 1; i <= 4; i++) agent('done000' + i, { agentType: 'Explore', description: 'finished ' + i, finished: true }, line('user', 'task ' + i));
agent('live0001', { agentType: 'general-purpose', description: 'count words' }, line('user', 'Count the words'));
const hook = event => fetch(process.env.GLARING_HOOK_URL + '?tab=' + process.env.GLARING_TAB + '&cli=claude&event=' + event, {
	method: 'POST', headers: { 'x-glaring-token': process.env.GLARING_HOOK_TOKEN }, body: JSON.stringify({ session_id: session, agent_id: event.startsWith('Subagent') ? 'live0001' : undefined })
});
hook('UserPromptSubmit').then(() => hook('SubagentStart'));
setTimeout(() => {
	const log = path.join(dir, 'agent-live0001.jsonl');
	fs.appendFileSync(log, line('assistant', [{ type: 'tool_use', name: 'Read', input: { file_path: 'words.txt' } }]));
	fs.appendFileSync(log, line('assistant', [{ type: 'text', text: '<b>three</b> words' }]));
	hook('SubagentStop');
}, 12000);
setTimeout(() => {}, 60000);`;

test('the subagents of a tab are listed under it and can be watched', async ({ page, request }) => {
	await saveSettings(request, { 'consoleTabs@e2e': null, consoleSecs: null, consolePages: null, consoleSecPage: null, lang: 'en', homeDir: tempDir('home') });
	const cli = path.join(tempDir('cli'), 'cli.js');
	fs.writeFileSync(cli, FAKE_CLI);
	await page.goto('/');
	await expect(page.locator('[data-st]')).toHaveText('TTY active');
	await typeInTerminal(page, `node "${cli}"`);

	// Running ones and the latest three finished; the rest on request.
	await expect(page.locator('[data-sub="live0001"]')).toHaveAttribute('data-sub-status', 'running');
	await expect(page.locator('[data-sub]')).toHaveCount(4);
	await page.locator('[data-sub-more]').click();
	await expect(page.locator('[data-sub]')).toHaveCount(5);

	// Shown in place of the terminal, and followed as it goes on.
	await page.locator('[data-sub="live0001"]').click();
	const view = page.locator('[data-subagent-view]');
	await expect(view.locator('[data-sub-entry="prompt"]')).toContainText('Count the words');
	await expect(page.locator('[data-wrap]')).toBeHidden();
	await expect(view.locator('[data-sub-entry="tool"]')).toContainText('words.txt', { timeout: 20000 });
	// Markup of a log is text.
	await expect(view.locator('[data-sub-entry="answer"]')).toContainText('<b>three</b> words');
	await expect(view.locator('[data-sub-entry="answer"] b')).toHaveCount(0);
	await expect(view.locator('[data-sub-state]')).toContainText('finished');
	if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

	// Back by button, by Escape and by the tab's card.
	await view.locator('[data-sub-back]').click();
	await expect(page.locator('[data-wrap]')).toBeVisible();
	await page.locator('[data-sub="live0001"]').click();
	await page.keyboard.press('Escape');
	await expect(view).toHaveCount(0);
	await page.locator('[data-sub="live0001"]').click();
	await page.locator('[data-id] [data-title]').click();
	await expect(view).toHaveCount(0);

	await expect(page.locator('[data-sub="live0001"]')).toHaveAttribute('data-sub-status', 'done');
	await page.locator('[data-sub-clear]').click();
	await expect(page.locator('[data-sub]')).toHaveCount(0);
});
