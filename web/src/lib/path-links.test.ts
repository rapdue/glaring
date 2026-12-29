import { describe, expect, it } from 'vitest';
import { isProgram, pathCandidates } from './console/path-links';

const paths = (text: string) => pathCandidates(text).map((c) => (c.line ? `${c.path}@${c.line}` : c.path));

describe('pathCandidates', () => {
	it('finds absolute, relative and quoted paths, with line numbers', () => {
		expect(paths('C:\\work\\a.js and /etc/hosts, ~/x')).toEqual(['C:\\work\\a.js', '/etc/hosts', '~/x']);
		expect(paths('at src/lib/tab.ts:76:5.')).toEqual(['src/lib/tab.ts@76']);
		expect(paths('Update(server.js) "C:\\Program Files\\x"')).toEqual(['server.js', 'C:\\Program Files\\x']);
	});

	it('leaves words, URLs and network paths', () => {
		expect(paths('just some words. https://example.invalid/a.html \\\\host\\share\\a / ..')).toEqual([]);
	});
});

describe('isProgram', () => {
	it('takes a Windows .exe or .msi, nothing else', () => {
		expect(['C:\\work\\dist\\Setup.exe', 'd:/x/a.MSI'].every(isProgram)).toBe(true);
		expect(['C:\\a.exe.txt', 'C:\\a.js', '/usr/bin/tool.exe'].some(isProgram)).toBe(false);
	});
});
