import { describe, expect, it, vi } from 'vitest';
import { viewUrl } from './folder-views';

vi.mock('#lib/settings.svelte.js', () => ({ settings: {} }));

describe('viewUrl', () => {
	const own = 'http://127.0.0.1:4455';
	it('puts the folder in, encoded', () => {
		expect(viewUrl('http://localhost:8080/?cwd={folder}', 'C:\\a b&c', own)).toBe('http://localhost:8080/?cwd=C%3A%5Ca%20b%26c');
	});
	it('shows only web addresses of another origin', () => {
		for (const u of ['', 'localhost:8080', 'javascript:alert(1)', 'file:///etc/passwd', own + '/api/x']) expect(viewUrl(u, '/w', own)).toBe('');
	});
});
