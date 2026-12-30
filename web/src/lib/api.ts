// Client for the Glaring server's /api/<name> endpoints. GET for reads; POST (with the x-gv header
// the server requires against cross-site requests) for everything that changes something.

export class ApiError extends Error {}

type Params = Record<string, string | number | boolean | undefined | null>;

function query(params?: Params) {
	if (!params) return '';
	const q = new URLSearchParams();
	for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== false) q.set(k, v === true ? '1' : String(v));
	const s = q.toString();
	return s ? '?' + s : '';
}

async function parse<T>(r: Response): Promise<T> {
	// Only a remote server answers 401: the login ended.
	if (r.status === 401 && !['/login', '/setup'].includes(location.pathname)) location.assign('/login');
	let j: unknown;
	try {
		j = await r.json();
	} catch {
		throw new ApiError(`HTTP ${r.status}`);
	}
	if (j && typeof j === 'object' && 'error' in j && (j as { error: unknown }).error) throw new ApiError(String((j as { error: unknown }).error));
	if (!r.ok) throw new ApiError(`HTTP ${r.status}`);
	return j as T;
}

export async function get<T = unknown>(name: string, params?: Params): Promise<T> {
	return parse<T>(await fetch('/api/' + name + query(params)));
}

/** A file into a folder of the computer, in parts small enough for any proxy in front. */
export async function upload(dir: string, file: File, onprogress: (sent: number) => void) {
	const PART = 8 * 1024 * 1024;
	const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
	let offset = 0;
	do {
		const part = file.slice(offset, offset + PART);
		const last = offset + part.size >= file.size;
		const r = await fetch('/api/upload' + query({ dir, name: file.name, id, offset: String(offset), last }), {
			method: 'POST',
			headers: { 'x-gv': '1' },
			body: part
		});
		await parse(r);
		offset += part.size;
		onprogress(offset);
	} while (offset < file.size);
}

export async function post<T = unknown>(name: string, body: object = {}, opts: { keepalive?: boolean } = {}): Promise<T> {
	const r = await fetch('/api/' + name, {
		method: 'POST',
		keepalive: opts.keepalive,
		headers: { 'content-type': 'application/json', 'x-gv': '1' },
		body: JSON.stringify(body)
	});
	return parse<T>(r);
}
