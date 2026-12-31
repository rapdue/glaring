<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import X from '@lucide/svelte/icons/x';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import GlaringIcon from './GlaringIcon.svelte';
	import { mascot, type MascotTarget } from './mascot.svelte.js';
	import { ALL, con } from './store.svelte.js';
	import { t } from '#lib/i18n.svelte.js';

	// Floating animated Glaring cat:
	// - Never sits on top of buttons/inputs (finds a clear spot & dodges away when the cursor approaches)
	// - Dodges once, then lets you catch her: click so she says something, or hold and drag her
	// - Her basket (also dragged by holding) is where she sleeps for an hour, leaving you alone
	// - Typing resets the idle timer (never interrupts while you're writing)
	// - After 10s of stillness (mouse + keyboard), stalks & attacks the cursor once until you move again
	// - Strict request discipline so Hidden CLI is never spammed.
	const CAT_W = 44;
	const CAT_H = 48;
	const INTERACTIVE = 'button, a, input, select, textarea, [role="tab"], [role="button"]';
	const STALK_AFTER_MS = 7500;
	const ATTACK_AFTER_MS = 10000;
	const BUBBLE_MS = 10000; // a remark stays at least this long unless closed by hand
	const HOLD_MS = 400;
	const HELD_MS = 5000; // after being put somewhere she stays that long before dodging again
	const NAP_MS = 60 * 60 * 1000;
	const BED_W = 56;
	const BED_H = 22;
	const BED_KEY = 'glaringMascotBed';
	const NAP_KEY = 'glaringMascotSleepUntil';

	let x = $state(24);
	let y = $state(520);
	let walking = $state(false);
	let stalking = $state(false);
	let attacking = $state(false);
	let alerting = $state(false);
	let sleeping = $state(false);
	let grooming = $state<'' | 'paw' | 'butt'>('');
	let facingLeft = $state(false);
	let pupilX = $state(0);
	let pupilY = $state(0);
	let bubbleText = $state('');
	let bubbleVia = $state('');
	let bubbleOpen = $state(false);
	let dismissedSig = $state('');
	let lastAlertSig = $state('');
	let lastIdleMove = Date.now();

	// Mouse & keyboard tracking:
	// - dodgeCount counts consecutive dodges; after 3 dodges, allowCatchUntil lets the user click her.
	// - lastActivityAt tracks BOTH mouse movement and typing (keydown).
	// - idleAttacked ensures only 1 attack/quip per stillness cycle until the user moves again.
	let mouseX = -999;
	let mouseY = -999;
	let hasMouse = false;
	let lastActivityAt = Date.now();
	let lastDodgeAt = 0;
	let dodgeCount = 0;
	let allowCatchUntil = 0;
	let idleAttacked = false;
	let bubbleHovered = false;
	let bubbleShownAt = 0;

	// Dragging by hand: what is held, and the basket she sleeps in (per device: it is a screen spot).
	let dragging = $state<'' | 'cat' | 'bed'>('');
	let bed = $state({ x: 24, y: 520 });
	let napUntil = $state(0);
	let clock = $state(Date.now());
	let press: { what: 'cat' | 'bed'; px: number; py: number; dx: number; dy: number } | null = null;
	let holdTimer: ReturnType<typeof setTimeout> | undefined;
	let napTimer: ReturnType<typeof setTimeout> | undefined;
	let swallowClick = false;
	let holdUntil = 0; // after being put somewhere she stays there for a while
	const napping = $derived(napUntil > 0);

	let walkTimer: ReturnType<typeof setTimeout> | undefined;
	let groomTimer: ReturnType<typeof setTimeout> | undefined;
	let bubbleTimer: ReturnType<typeof setTimeout> | undefined;
	let patrolTimer: ReturnType<typeof setInterval> | undefined;
	let huntTimer: ReturnType<typeof setInterval> | undefined;

	const active = $derived(mascot.enabled && mascot.mode !== 'logo');
	const target = $derived<MascotTarget | null>(active ? mascot.findTarget() : null);

	let vw = $state(typeof window !== 'undefined' ? window.innerWidth : 1200);
	let vh = $state(typeof window !== 'undefined' ? window.innerHeight : 800);
	const bubbleLeft = $derived(x > vw - 300);
	const bubbleAbove = $derived(y > vh - 120);

	function stopGrooming() {
		clearTimeout(groomTimer);
		grooming = '';
	}

	function startGrooming(kind: 'paw' | 'butt', ms = 5500) {
		if (walking || stalking || attacking) return;
		sleeping = false;
		grooming = kind;
		clearTimeout(groomTimer);
		groomTimer = setTimeout(() => {
			grooming = '';
		}, ms);
	}

	function sidebarRect() {
		const el = document.querySelector<HTMLElement>('[data-side]');
		return el?.getBoundingClientRect() || new DOMRect(0, 0, 360, vh);
	}

	function chipRect(pageId: string) {
		const el = document.querySelector<HTMLElement>(`[data-page-id="${CSS.escape(pageId)}"]`);
		return el?.getBoundingClientRect() || null;
	}

	function clampPos(nx: number, ny: number) {
		return {
			x: Math.max(8, Math.min(vw - CAT_W - 8, Math.round(nx))),
			y: Math.max(8, Math.min(vh - CAT_H - 8, Math.round(ny)))
		};
	}

	/** Checks whether a cat box at (cx, cy) overlaps any interactive button/input/tab. */
	function hitsButton(cx: number, cy: number): boolean {
		const pad = 4;
		const r1 = { l: cx - pad, t: cy - pad, r: cx + CAT_W + pad, b: cy + CAT_H + pad };
		const els = document.querySelectorAll<HTMLElement>(INTERACTIVE);
		for (const el of els) {
			if (el.closest('[data-mascot-layer]')) continue;
			const br = el.getBoundingClientRect();
			if (br.width < 2 || br.height < 2) continue;
			if (r1.l < br.right && r1.r > br.left && r1.t < br.bottom && r1.b > br.top) return true;
		}
		return false;
	}

	/** Finds the nearest spot to (nx, ny) that does not sit on top of buttons or the mouse cursor. */
	function findClearSpot(nx: number, ny: number, avoidCursor = true): { x: number; y: number } {
		const sr = sidebarRect();
		const maxX = mascot.mode === 'roam' ? vw - CAT_W - 8 : Math.max(8, sr.right - CAT_W - 8);
		const fit = (px: number, py: number) => ({
			x: Math.max(8, Math.min(maxX, Math.round(px))),
			y: Math.max(8, Math.min(vh - CAT_H - 8, Math.round(py)))
		});
		const farFromCursor = (px: number, py: number) =>
			!avoidCursor || !hasMouse || Math.hypot(px + CAT_W / 2 - mouseX, py + CAT_H / 2 - mouseY) > 95;

		const first = fit(nx, ny);
		if (!hitsButton(first.x, first.y) && farFromCursor(first.x, first.y)) return first;

		for (const dist of [48, 86, 130, 180]) {
			for (let a = 0; a < 12; a++) {
				const ang = (a * Math.PI * 2) / 12;
				const p = fit(nx + Math.cos(ang) * dist, ny + Math.sin(ang) * dist);
				if (!hitsButton(p.x, p.y) && farFromCursor(p.x, p.y)) return p;
			}
		}
		const fallback = fit(sr.right - CAT_W - 14, vh - CAT_H - 14);
		if (!hitsButton(fallback.x, fallback.y)) return fallback;
		return first;
	}

	function moveTo(
		nx: number,
		ny: number,
		opts: { alert?: boolean; fast?: boolean; clear?: boolean; onArrive?: () => void } = {}
	) {
		const dest = opts.clear === false ? clampPos(nx, ny) : findClearSpot(nx, ny, false);
		const dist = Math.hypot(dest.x - x, dest.y - y);
		stopGrooming();
		if (dist < 4) {
			if (opts.alert) {
				alerting = true;
				setTimeout(() => (alerting = false), 1000);
			}
			opts.onArrive?.();
			return;
		}
		facingLeft = dest.x < x;
		sleeping = false;
		walking = true;
		alerting = false;
		x = dest.x;
		y = dest.y;
		clearTimeout(walkTimer);
		const dur = opts.fast
			? Math.max(200, Math.min(460, Math.round(dist * 1.1)))
			: Math.max(450, Math.min(1250, Math.round(dist * 2.3)));
		walkTimer = setTimeout(() => {
			walking = false;
			if (opts.alert) {
				alerting = true;
				setTimeout(() => (alerting = false), 1000);
			}
			opts.onArrive?.();
		}, dur);
	}

	/**
	 * Dodges away from an approaching mouse cursor and drops into stalking/attack stance.
	 * After 3 consecutive dodges, stops dodging for 8s so the user can catch & click the cat!
	 */
	function dodgeFromCursor(force = false) {
		const now = Date.now();
		if (!force) {
			if (now < allowCatchUntil) return;
			if (now - lastDodgeAt < 650) return;
			if (now - lastDodgeAt > 10000) dodgeCount = 0;
			if (dodgeCount >= 1) {
				// Chased once -> she lets herself be clicked or picked up.
				allowCatchUntil = now + 8000;
				dodgeCount = 0;
				stalking = false;
				return;
			}
			dodgeCount++;
		}
		lastDodgeAt = now;
		attacking = false;
		stopGrooming();
		sleeping = false;

		const cx = x + CAT_W / 2;
		const cy = y + CAT_H / 2;
		let dx = cx - mouseX;
		let dy = cy - mouseY;
		const len = Math.hypot(dx, dy) || 1;
		dx /= len;
		dy /= len;

		const rawX = cx + dx * 145 - CAT_W / 2;
		const rawY = cy + dy * 135 - CAT_H / 2;
		const spot = findClearSpot(rawX, rawY, true);
		stalking = true;
		moveTo(spot.x, spot.y, {
			fast: true,
			clear: false,
			onArrive: () => {
				facingLeft = mouseX < x + CAT_W / 2;
			}
		});
	}

	// A bubble that goes away under the cursor never reports the mouse leaving: without this she would
	// think it is still being pointed at, and never dodge or pounce again.
	$effect(() => {
		if (!bubbleOpen) bubbleHovered = false;
	});

	function showBubble(text: string, via = '', persist = false) {
		if (!text) return;
		bubbleText = text;
		bubbleVia = via;
		bubbleOpen = true;
		bubbleShownAt = Date.now();
		clearTimeout(bubbleTimer);
		if (!persist) closeBubbleSoon();
	}

	/** Closes the bubble, but not before it has been up for BUBBLE_MS. */
	function closeBubbleSoon() {
		clearTimeout(bubbleTimer);
		bubbleTimer = setTimeout(() => (bubbleOpen = false), Math.max(0, bubbleShownAt + BUBBLE_MS - Date.now()));
	}

	function save(key: string, value: string) {
		try {
			localStorage.setItem(key, value);
		} catch {
			// only kept for this window then
		}
	}

	/** Where the basket stands unless it was moved by hand: just above the music box, else above the usage. */
	function bedHome() {
		const sr = sidebarRect();
		const below = document.querySelector('[data-side] [data-spotify]') ?? document.querySelector('[data-side] [data-usage]');
		return clampBed(sr.right - BED_W - 16, (below?.getBoundingClientRect().top ?? sr.bottom - 60) - BED_H - 2);
	}

	/** Puts the basket where it belongs; the boxes under it come, go and grow, so this is asked often. */
	function placeBed() {
		if (dragging === 'bed') return;
		let saved: { x?: number; y?: number } | null = null;
		try {
			saved = JSON.parse(localStorage.getItem(BED_KEY) || 'null');
		} catch {
			// the default spot
		}
		const next = saved?.x !== undefined && saved.y !== undefined ? clampBed(saved.x, saved.y) : bedHome();
		if (next.x === bed.x && next.y === bed.y) return;
		bed = next;
		if (napping) layIntoBed();
	}

	// Reset from the settings.
	$effect(() => {
		if (mascot.bedResets) untrack(placeBed);
	});

	function layIntoBed() {
		facingLeft = false;
		x = bed.x + (BED_W - CAT_W) / 2;
		y = bed.y - CAT_H / 2;
	}

	function fallAsleep(until: number) {
		napUntil = until;
		save(NAP_KEY, String(until));
		clearTimeout(walkTimer);
		stopGrooming();
		walking = stalking = attacking = alerting = false;
		bubbleOpen = false;
		sleeping = true;
		layIntoBed();
		clearTimeout(napTimer);
		napTimer = setTimeout(wakeUp, until - Date.now());
	}

	function wakeUp() {
		clearTimeout(napTimer);
		napUntil = 0;
		sleeping = false;
		save(NAP_KEY, '0');
		lastActivityAt = lastIdleMove = Date.now();
	}

	function onPressStart(e: PointerEvent, what: 'cat' | 'bed') {
		if (e.button !== 0) return;
		const at = what === 'cat' ? { x, y } : bed;
		press = { what, px: e.clientX, py: e.clientY, dx: e.clientX - at.x, dy: e.clientY - at.y };
		swallowClick = false;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		clearTimeout(holdTimer);
		holdTimer = setTimeout(startDrag, HOLD_MS);
	}

	function startDrag() {
		clearTimeout(holdTimer);
		if (!press || dragging) return;
		dragging = press.what;
		swallowClick = true;
		if (dragging === 'cat') {
			if (napping) wakeUp();
			clearTimeout(walkTimer);
			stopGrooming();
			walking = stalking = attacking = sleeping = false;
			alerting = true;
		}
	}

	function onPressMove(e: PointerEvent) {
		if (!press) return;
		if (!dragging && Math.hypot(e.clientX - press.px, e.clientY - press.py) > 8) startDrag();
		if (!dragging) return;
		if (dragging === 'cat') {
			const p = clampPos(e.clientX - press.dx, e.clientY - press.dy);
			x = p.x;
			y = p.y;
		} else {
			bed = clampBed(e.clientX - press.dx, e.clientY - press.dy);
			if (napping) layIntoBed();
		}
	}

	function onPressEnd() {
		clearTimeout(holdTimer);
		press = null;
		const held = dragging;
		dragging = '';
		if (held === 'bed') save(BED_KEY, JSON.stringify(bed));
		if (held !== 'cat') return;
		alerting = false;
		lastActivityAt = lastIdleMove = Date.now();
		holdUntil = allowCatchUntil = Date.now() + HELD_MS;
		if (Math.hypot(x + CAT_W / 2 - (bed.x + BED_W / 2), y + CAT_H / 2 - bed.y) < 52) fallAsleep(Date.now() + NAP_MS);
	}

	const clampBed = (nx: number, ny: number) => ({
		x: Math.max(8, Math.min(vw - BED_W - 8, Math.round(nx))),
		y: Math.max(CAT_H / 2 + 8, Math.min(vh - BED_H - 8, Math.round(ny)))
	});

	/**
	 * Where she goes for a finished or waiting job: onto the row of its tab when the sidebar shows it
	 * (folded up: its logo), else up to the chip of its page. She sits there on purpose, although
	 * both are buttons: a click on her leads to the same place, and she makes way for the cursor.
	 */
	function spotFor(tg: MascotTarget): { x: number; y: number } | null {
		const id = CSS.escape(tg.tabId);
		const row = document.querySelector<HTMLElement>(`[data-side] [data-id="${id}"], [data-side] [data-fold-tab="${id}"]`);
		if (row) {
			row.scrollIntoView({ block: 'nearest' });
			const r = row.getBoundingClientRect();
			// Left of the "done" / "waiting" pill at the end of the row.
			return clampPos(Math.max(r.right, r.left + 130) - CAT_W - 64, r.top + r.height / 2 - CAT_H / 2);
		}
		const cr = chipRect(tg.pageId);
		return cr ? clampPos(cr.left + cr.width / 2 - CAT_W / 2, cr.bottom - 4) : null;
	}

	/** The page of the job is the one on screen: then she names the tab, not the page. */
	const isHere = (tg: MascotTarget) => con.page === ALL || con.page === tg.pageId;
	const nameOf = (tg: MascotTarget) => (isHere(tg) ? tg.tabTitle : tg.pageName);

	function walkToTarget(tg: MascotTarget, announce: boolean) {
		if (napping || dragging) return;
		stalking = false;
		attacking = false;
		const sr = sidebarRect();
		const spot = spotFor(tg) ?? findClearSpot(sr.left + 20, sr.top + 110, true);
		moveTo(spot.x, spot.y, {
			alert: true,
			clear: false,
			onArrive: async () => {
				if (!announce || mascot.quips === 'off' || napping) return;
				const q = await mascot.getQuip({
					event: tg.kind,
					pageName: isHere(tg) ? '' : tg.pageName,
					tabTitle: tg.tabTitle,
					tabCli: tg.tabCli,
					count: tg.count,
					dir: tg.dir
				});
				if (q.text && !napping) showBubble(q.text, q.via, true);
			}
		});
	}

	// React whenever a page finishes a job or needs attention.
	$effect(() => {
		if (!active) {
			bubbleOpen = false;
			stalking = false;
			attacking = false;
			stopGrooming();
			return;
		}
		const tg = target;
		if (napping) return;
		if (!tg) {
			if (lastAlertSig) {
				lastAlertSig = '';
				dismissedSig = '';
				closeBubbleSoon();
			}
			return;
		}
		if (tg.signature === dismissedSig) return;
		const isNew = tg.signature !== lastAlertSig;
		lastAlertSig = tg.signature;
		if (isNew) {
			walkToTarget(tg, true);
		}
	});

	async function onCatClick() {
		// The click that ends a drag is none; a sleeping cat is only woken by lifting her out.
		if (swallowClick || napping) {
			swallowClick = false;
			return;
		}
		sleeping = false;
		stalking = false;
		attacking = false;
		dodgeCount = 0;
		allowCatchUntil = 0;
		lastActivityAt = Date.now();
		stopGrooming();
		if (target && target.signature !== dismissedSig) {
			mascot.jumpTo(target);
			bubbleOpen = false;
			dismissedSig = target.signature;
			return;
		}
		alerting = true;
		setTimeout(() => (alerting = false), 900);
		if (mascot.quips === 'off') return;
		const q = await mascot.getQuip({ event: 'poke' });
		if (q.text) showBubble(q.text, q.via, false);
	}

	function dismissBubble(e: MouseEvent) {
		e.stopPropagation();
		bubbleOpen = false;
		if (target) dismissedSig = target.signature;
	}

	function jumpFromBubble(e: MouseEvent) {
		e.stopPropagation();
		if (!target) return;
		mascot.jumpTo(target);
		bubbleOpen = false;
		dismissedSig = target.signature;
	}

	function onKeyDown() {
		if (!active) return;
		// Typing counts as activity: never attack or trigger idle quips while writing!
		lastActivityAt = Date.now();
		idleAttacked = false;
		if (attacking || stalking) {
			attacking = false;
			stalking = false;
		}
	}

	function onMouseMove(e: MouseEvent) {
		if (!active) return;
		if (press || napping) return;
		const moved = Math.hypot(e.clientX - mouseX, e.clientY - mouseY);
		mouseX = e.clientX;
		mouseY = e.clientY;
		hasMouse = true;
		const now = Date.now();

		if (moved > 8) {
			lastActivityAt = now;
			// Movement re-arms the 10s stillness cycle for the next time the mouse stops.
			idleAttacked = false;
			if (attacking) {
				dodgeFromCursor(true);
				return;
			}
		}

		if (!sleeping && !grooming) {
			const dx = Math.max(-3, Math.min(3, (mouseX - (x + CAT_W / 2)) / 90));
			const dy = Math.max(-2, Math.min(2, (mouseY - (y + CAT_H / 2)) / 90));
			pupilX = dx;
			pupilY = dy;
			if (stalking) facingLeft = mouseX < x + CAT_W / 2;
		}

		// Dodge away when cursor approaches — unless the user already chased her 3 times (let them click!)
		// or is hovering the speech bubble.
		const distToCat = Math.hypot(mouseX - (x + CAT_W / 2), mouseY - (y + CAT_H / 2));
		if (!bubbleHovered && distToCat < 86) {
			dodgeFromCursor(false);
		}
	}

	function onMouseLeave() {
		hasMouse = false;
		attacking = false;
		stalking = false;
	}

	function onResize() {
		vw = window.innerWidth;
		vh = window.innerHeight;
		placeBed();
		if (napping) return layIntoBed();
		const p = findClearSpot(x, y, false);
		x = p.x;
		y = p.y;
	}

	/**
	 * Watches for 10s of complete stillness (no mouse movement AND no typing):
	 * - 7.5s..10s: crouch in stalking stance looking at the cursor
	 * - >= 10s: pounce & attack the cursor once (and optionally 1 quip) until the user moves/types again!
	 */
	function huntTick() {
		if (!active || !hasMouse || bubbleHovered || napping || press) return;
		const now = Date.now();
		if (now < allowCatchUntil || now < holdUntil) return;
		const stillMs = now - lastActivityAt;
		const sr = sidebarRect();
		const mouseInRange = mascot.mode === 'roam' || mouseX <= sr.right + 160;
		if (!mouseInRange) {
			if (attacking) attacking = false;
			return;
		}

		// Already attacked during this stillness period -> keep swiping without sending any more requests!
		if (idleAttacked) return;

		if (stillMs >= STALK_AFTER_MS && stillMs < ATTACK_AFTER_MS && !attacking) {
			stopGrooming();
			sleeping = false;
			stalking = true;
			facingLeft = mouseX < x + CAT_W / 2;
			return;
		}

		if (stillMs >= ATTACK_AFTER_MS) {
			idleAttacked = true; // Only once per stillness cycle!
			stopGrooming();
			sleeping = false;
			stalking = false;
			const cx = x + CAT_W / 2;
			const cy = y + CAT_H / 2;
			const side = cx < mouseX ? -1 : 1;
			const tx = mouseX + side * 22 - CAT_W / 2;
			const ty = mouseY - CAT_H / 2 + 4;
			facingLeft = side > 0;
			moveTo(tx, ty, {
				fast: true,
				clear: false,
				onArrive: async () => {
					if (Date.now() - lastActivityAt < ATTACK_AFTER_MS - 300) return;
					attacking = true;
					facingLeft = mouseX < x + CAT_W / 2;
					if (mascot.quips !== 'off') {
						const q = await mascot.getQuip({ event: 'idle' });
						if (q.text && attacking) showBubble(q.text, q.via, false);
					}
				}
			});
		}
	}

	function patrolTick() {
		clock = Date.now();
		if (!active || walking || attacking || napping || press) return;
		const now = Date.now();
		if (now < allowCatchUntil || now < holdUntil) return;

		// Relax stalking stance once mouse moved away.
		if (stalking && now - lastActivityAt < 2500 && Math.hypot(mouseX - (x + CAT_W / 2), mouseY - (y + CAT_H / 2)) > 170) {
			stalking = false;
		}
		if (stalking) return;

		// If there is an active un-dismissed target, stay near its chip (without covering buttons).
		if (target && target.signature !== dismissedSig) {
			const spot = spotFor(target);
			const inTheWay = spot && hasMouse && Math.hypot(spot.x + CAT_W / 2 - mouseX, spot.y + CAT_H / 2 - mouseY) <= 95;
			if (spot && !inTheWay && Math.hypot(spot.x - x, spot.y - y) > 12) moveTo(spot.x, spot.y, { clear: false });
			return;
		}

		if (grooming) return;
		if (now - lastIdleMove < 12000) return;
		lastIdleMove = now;

		// Idle cat animations only (no background CLI requests during casual strolling).
		const roll = Math.random();
		if (roll < 0.2) {
			startGrooming('paw', 5200);
			return;
		}
		if (roll < 0.36) {
			startGrooming('butt', 5600);
			return;
		}
		if (roll < 0.48 && !con.tabs.some((tab) => tab.working)) {
			sleeping = true;
			return;
		}

		const sr = sidebarRect();
		if (mascot.mode === 'roam') {
			const lane = Math.random();
			let nx: number, ny: number;
			if (lane < 0.55) {
				nx = 24 + Math.random() * Math.max(60, vw - 110);
				ny = vh - CAT_H - 14;
			} else if (lane < 0.85) {
				nx = sr.left + 16 + Math.random() * Math.max(20, sr.width - 76);
				ny = Math.max(140, sr.bottom - 190 + Math.random() * 110);
			} else {
				nx = vw - CAT_W - 14;
				ny = 80 + Math.random() * Math.max(60, vh - 180);
			}
			const spot = findClearSpot(nx, ny, true);
			moveTo(spot.x, spot.y, { clear: false });
		} else {
			const nx = sr.left + 14 + Math.random() * Math.max(20, sr.width - 74);
			const ny = Math.max(130, sr.bottom - 200 + Math.random() * 120);
			const spot = findClearSpot(nx, ny, true);
			moveTo(spot.x, spot.y, { clear: false });
		}
	}

	onMount(() => {
		if (mascot.quips === 'cli') mascot.loadInfo();
		const sr = sidebarRect();
		const spot = findClearSpot(sr.right - CAT_W - 16, Math.max(160, sr.bottom - 140), false);
		x = spot.x;
		y = spot.y;
		let until = 0;
		try {
			until = Number(localStorage.getItem(NAP_KEY)) || 0;
		} catch {
			// no nap then
		}
		placeBed();
		if (until > Date.now()) fallAsleep(until);
		patrolTimer = setInterval(patrolTick, 3500);
		huntTimer = setInterval(() => {
			placeBed();
			huntTick();
		}, 550);
	});

	onDestroy(() => {
		clearTimeout(walkTimer);
		clearTimeout(groomTimer);
		clearTimeout(bubbleTimer);
		clearTimeout(holdTimer);
		clearTimeout(napTimer);
		clearInterval(patrolTimer);
		clearInterval(huntTimer);
	});
</script>

<svelte:window onmousemove={onMouseMove} onmouseleave={onMouseLeave} onkeydowncapture={onKeyDown} onresize={onResize} />

{#if active}
	<div class="pointer-events-none fixed inset-0 z-40 overflow-hidden" data-mascot-layer>
		<button
			type="button"
			class="pointer-events-auto absolute cursor-grab touch-none focus:outline-none {dragging === 'bed' ? 'cursor-grabbing' : ''}"
			style:left="{bed.x}px"
			style:top="{bed.y}px"
			style:width="{BED_W}px"
			style:height="{BED_H}px"
			title={t.mascot_bed_tip()}
			aria-label={t.mascot_bed_tip()}
			onpointerdown={(e) => onPressStart(e, 'bed')}
			onpointermove={onPressMove}
			onpointerup={onPressEnd}
			onpointercancel={onPressEnd}
			data-mascot-bed
		>
			<svg viewBox="0 0 56 22" class="size-full" aria-hidden="true">
				<ellipse cx="28" cy="11" rx="27" ry="10" fill="#8a5a3b" />
				<ellipse cx="28" cy="9" rx="21" ry="6.5" fill="#c9575b" />
				<path d="M4 13c8 9 40 9 48 0" fill="none" stroke="#6b4329" stroke-width="2" stroke-linecap="round" />
			</svg>
		</button>
		<div
			class="mascot-actor pointer-events-auto absolute {stalking || attacking ? 'is-fast' : ''} {dragging ? 'is-dragged' : ''}"
			style:left="{x}px"
			style:top="{y}px"
			data-mascot
			data-mode={mascot.mode}
			data-napping={napping || undefined}
		>
			<button
				type="button"
				class="group relative flex size-11 cursor-pointer touch-none items-center justify-center rounded-full transition-transform hover:scale-110 focus:outline-none {dragging === 'cat' ? 'scale-110 !cursor-grabbing' : ''}"
				title={napping ? t.mascot_napping_tip({ min: String(Math.max(1, Math.ceil((napUntil - clock) / 60000))) }) : target ? `${nameOf(target)}: ${target.kind === 'needs' ? t.tab_waiting() : t.done()}` : t.mascot_poke_tip()}
				onclick={onCatClick}
				onpointerdown={(e) => onPressStart(e, 'cat')}
				onpointermove={onPressMove}
				onpointerup={onPressEnd}
				onpointercancel={onPressEnd}
				data-mascot-cat
			>
				<GlaringIcon full size={40} animated {walking} {stalking} {attacking} {alerting} {sleeping} {grooming} {facingLeft} {pupilX} {pupilY} />
				{#if !napping && target && target.signature !== dismissedSig}
					<span
						class="absolute top-0 right-0 flex size-3.5 items-center justify-center rounded-full text-[9px] font-bold text-white shadow {target.kind === 'needs' ? 'bg-warn' : 'bg-link'}"
						data-mascot-badge>{target.count > 9 ? '!' : target.count}</span
					>
				{/if}
			</button>

			{#if bubbleOpen && bubbleText}
				<div
					class="mascot-bubble pointer-events-auto absolute w-[240px] rounded-xl border border-amber-400/50 bg-card/95 px-3 py-2 text-[12px] leading-snug text-foreground shadow-xl backdrop-blur-md {bubbleLeft ? 'right-12' : 'left-12'} {bubbleAbove ? 'bottom-1' : '-top-1'}"
					role="presentation"
					onmouseenter={() => (bubbleHovered = true)}
					onmouseleave={() => (bubbleHovered = false)}
					data-mascot-bubble
				>
					<button
						type="button"
						class="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded text-dim transition-colors hover:bg-hover-2 hover:text-foreground"
						title={t.close()}
						onclick={dismissBubble}
					>
						<X class="size-3" />
					</button>
					<div class="pr-4">{bubbleText}</div>
					<div class="mt-1.5 flex items-center justify-between gap-2">
						{#if target && target.signature !== dismissedSig}
							<button
								type="button"
								class="inline-flex items-center gap-1 rounded-md border border-link-border bg-link-bg px-2 py-0.5 text-[11px] font-medium text-link transition-colors hover:brightness-110"
								onclick={jumpFromBubble}
								data-mascot-jump
							>
								<span class="max-w-[120px] truncate">{nameOf(target)}</span>
								<ArrowRight class="size-3" />
							</button>
						{/if}
						{#if bubbleVia && bubbleVia !== 'local'}
							<span class="ml-auto truncate font-mono text-[9.5px] text-dim-2">{bubbleVia}</span>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	</div>
{/if}

<style>
	.mascot-actor {
		transition:
			left 0.8s cubic-bezier(0.42, 0.04, 0.58, 0.96),
			top 0.65s cubic-bezier(0.42, 0.04, 0.58, 0.96);
	}
	.mascot-actor.is-fast {
		transition:
			left 0.28s cubic-bezier(0.22, 0.65, 0.36, 1),
			top 0.28s cubic-bezier(0.22, 0.65, 0.36, 1);
	}
	.mascot-actor.is-dragged {
		transition: none;
	}
	.mascot-bubble {
		animation: bubblePop 0.18s ease-out;
	}
	@keyframes bubblePop {
		from {
			opacity: 0;
			transform: translateY(4px) scale(0.95);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.mascot-actor,
		.mascot-bubble {
			transition: none !important;
			animation: none !important;
		}
	}
</style>
