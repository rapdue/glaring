// Login of a remote Glaring server (/auth/*, see server-auth.js): passkeys.
import { startAuthentication, startRegistration, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';

export type Passkey = { id: string; name: string; created: number; used: number };
export type LoginSession = { id: string; label: string; passkey: string; created: number; used: number; current: boolean; paired?: boolean };
/** paired: this login is a paired Glaring, which cannot change who may log in. */
export type Devices = { paired?: boolean; passkeys: Passkey[]; sessions: LoginSession[] };

async function call<T>(path: string, body?: object): Promise<T> {
	const r = await fetch('/auth/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-gv': '1' }, body: JSON.stringify(body) } : undefined);
	const j = (await r.json().catch(() => ({}))) as T & { error?: string };
	if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
	return j;
}

/** "Chrome · Windows": what a browser says about itself, short enough for a list. */
export function deviceName(ua: string) {
	const find = (list: [RegExp, string][]) => list.find(([re]) => re.test(ua))?.[1];
	const browser = find([[/Electron\//, 'Glaring'], [/Edg\w*\//, 'Edge'], [/Firefox\/|FxiOS\//, 'Firefox'], [/Chrome\/|CriOS\//, 'Chrome'], [/Safari\//, 'Safari']]);
	const system = find([[/Android/, 'Android'], [/iPhone|iPad/, 'iOS'], [/Windows/, 'Windows'], [/Mac OS X/, 'macOS'], [/Linux/, 'Linux']]);
	return [browser, system].filter(Boolean).join(' · ') || ua.slice(0, 40);
}

/** A paired Glaring showed this code; returns its name. */
export const approvePairing = async (code: string) => (await call<{ name: string }>('pair/approve', { code })).name;

export const setupValid = async (setup: string) => (await call<{ valid: boolean }>('setup', { setup })).valid;

/** setup: the token of a setup link; without it the current login allows adding a passkey. */
export async function registerPasskey(name: string, setup = '') {
	const { ceremony, options } = await call<{ ceremony: string; options: PublicKeyCredentialCreationOptionsJSON }>('register/options', { setup });
	const response = await startRegistration({ optionsJSON: options });
	await call('register', { ceremony, response, name });
}

export async function logIn() {
	const { ceremony, options } = await call<{ ceremony: string; options: PublicKeyCredentialRequestOptionsJSON }>('login/options', {});
	const response = await startAuthentication({ optionsJSON: options });
	await call('login', { ceremony, response });
}

export const logOut = () => call('logout', {});
export const devices = () => call<Devices>('devices');
export const removeDevice = (what: { passkey: string } | { session: string }) => call('devices/remove', what);
