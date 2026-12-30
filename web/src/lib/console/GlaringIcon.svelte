<script lang="ts">
	// Animated Glaring cat SVG based on /favicon.svg: compact head-only (header logo) or full cat
	// with walking paws, tail, grooming poses (paw & butt wash), stalking crouch, and mouse-attack swipes.
	let {
		full = false,
		size = 18,
		animated = true,
		walking = false,
		stalking = false,
		attacking = false,
		alerting = false,
		sleeping = false,
		grooming = '',
		facingLeft = false,
		pupilX = 0,
		pupilY = 0,
		class: cls = ''
	}: {
		full?: boolean;
		size?: number;
		animated?: boolean;
		walking?: boolean;
		stalking?: boolean;
		attacking?: boolean;
		alerting?: boolean;
		sleeping?: boolean;
		grooming?: '' | 'paw' | 'butt';
		facingLeft?: boolean;
		pupilX?: number;
		pupilY?: number;
		class?: string;
	} = $props();

	const px = $derived(Math.max(-3, Math.min(3, pupilX)));
	const py = $derived(Math.max(-2.2, Math.min(2.2, pupilY)));
	const wideEyes = $derived(stalking || attacking);
</script>

{#if full}
	<svg
		viewBox="0 0 200 220"
		width={size}
		height={Math.round(size * 1.1)}
		class="glaring-cat-svg overflow-visible select-none {animated ? 'is-anim' : ''} {walking ? 'is-walk' : ''} {stalking ? 'is-stalk' : ''} {attacking ? 'is-attack' : ''} {alerting ? 'is-alert' : ''} {grooming === 'paw' ? 'is-groom-paw' : ''} {grooming === 'butt' ? 'is-groom-butt' : ''} {facingLeft ? 'is-flip' : ''} {cls}"
		aria-hidden="true"
	>
		<!-- Tail -->
		<path
			class="cat-tail"
			d="M138 148 Q175 135 170 100 Q168 88 158 92"
			fill="none"
			stroke="#17181d"
			stroke-width="12"
			stroke-linecap="round"
		/>
		<path
			class="cat-tail"
			d="M138 148 Q175 135 170 100 Q168 88 158 92"
			fill="none"
			stroke="#f5b21f"
			stroke-opacity="0.22"
			stroke-width="2.5"
			stroke-linecap="round"
		/>

		<g class="cat-body">
			<!-- Iconic raised back leg when grooming butt ("Popo putzen") -->
			{#if grooming === 'butt'}
				<g class="leg-up">
					<path
						d="M126 154 Q146 116 142 64"
						fill="none"
						stroke="#17181d"
						stroke-width="20"
						stroke-linecap="round"
					/>
					<path
						d="M126 154 Q146 116 142 64"
						fill="none"
						stroke="#2d303c"
						stroke-width="2.5"
						stroke-linecap="round"
					/>
					<ellipse cx="142" cy="59" rx="11" ry="8" fill="#17181d" stroke="#2d303c" stroke-width="2" />
					<circle cx="139" cy="58" r="2.3" fill="#f48fb1" />
					<circle cx="145" cy="58" r="2.3" fill="#f48fb1" />
				</g>
			{/if}

			<!-- Body -->
			<ellipse cx="100" cy="158" rx="42" ry="30" fill="#17181d" stroke="#2d303c" stroke-width="3" />

			<!-- Paws -->
			{#if attacking}
				<!-- Swiping front paws attacking the mouse cursor! -->
				<g class="swipe-l">
					<path d="M74 156 Q44 140 30 120" fill="none" stroke="#17181d" stroke-width="15" stroke-linecap="round" />
					<ellipse cx="27" cy="116" rx="11" ry="8" fill="#17181d" stroke="#f5b21f" stroke-opacity="0.5" stroke-width="2" />
				</g>
				<g class="swipe-r">
					<path d="M122 156 Q146 142 156 124" fill="none" stroke="#17181d" stroke-width="15" stroke-linecap="round" />
					<ellipse cx="158" cy="120" rx="11" ry="8" fill="#17181d" stroke="#f5b21f" stroke-opacity="0.5" stroke-width="2" />
				</g>
			{:else}
				{#if grooming !== 'paw'}
					<ellipse class="paw-l" cx="76" cy="186" rx="13" ry="9" fill="#17181d" stroke="#2d303c" stroke-width="2.5" />
				{/if}
				{#if grooming !== 'butt'}
					<ellipse class="paw-r" cx="124" cy="186" rx="13" ry="9" fill="#17181d" stroke="#2d303c" stroke-width="2.5" />
				{:else}
					<ellipse cx="88" cy="186" rx="13" ry="9" fill="#17181d" stroke="#2d303c" stroke-width="2.5" />
				{/if}
			{/if}

			<!-- Original Glaring Cat Head -->
			<g class="cat-head" transform={grooming === 'butt' ? 'translate(106 126) rotate(22) scale(1.42)' : 'translate(100 94) scale(1.48)'}>
				<path
					d="M-40 4L-38 -46L-14 -28Q0 -33 14 -28L38 -46L40 4Q40 36 0 36Q-40 36 -40 4Z"
					fill="#17181d"
					stroke="#2d303c"
					stroke-width="4"
					stroke-linejoin="round"
				/>
				<g class={sleeping || grooming ? '' : 'cat-eyes'}>
					{#if sleeping || grooming}
						<path d="M-28 4 Q-17 11 -6 4" fill="none" stroke="#f5b21f" stroke-width="3.2" stroke-linecap="round" />
						<path d="M6 4 Q17 11 28 4" fill="none" stroke="#f5b21f" stroke-width="3.2" stroke-linecap="round" />
					{:else}
						<g transform="translate(-17 2)">
							<circle r="11.5" fill="#f5b21f" />
							<ellipse rx={wideEyes ? 6.6 : 3.22} ry={wideEyes ? 8.8 : 7.82} cx={px} cy={1.38 + py} fill="#17181d" />
							{#if !wideEyes}<path d="M-13.5 -13.5H13.5V-7.475L-13.5 -0.575Z" fill="#17181d" />{/if}
						</g>
						<g transform="translate(17 2)">
							<circle r="11.5" fill="#f5b21f" />
							<ellipse rx={wideEyes ? 6.6 : 3.22} ry={wideEyes ? 8.8 : 7.82} cx={px} cy={1.38 + py} fill="#17181d" />
							{#if !wideEyes}<path d="M-13.5 -13.5H13.5V-0.575L-13.5 -7.475Z" fill="#17181d" />{/if}
						</g>
					{/if}
				</g>
				{#if grooming}
					<ellipse class="cat-tongue" cx={grooming === 'butt' ? 8 : -4} cy="24" rx="5.5" ry="7.5" fill="#f48fb1" />
				{/if}
			</g>

			<!-- Raised front paw washing face/ear ("sich putzen") -->
			{#if grooming === 'paw'}
				<g class="groom-paw">
					<path d="M72 152 Q54 130 66 106" fill="none" stroke="#17181d" stroke-width="16" stroke-linecap="round" />
					<ellipse cx="68" cy="102" rx="12" ry="9" fill="#17181d" stroke="#2d303c" stroke-width="2" />
					<circle cx="66" cy="101" r="2.2" fill="#f48fb1" />
					<circle cx="71" cy="101" r="2.2" fill="#f48fb1" />
				</g>
			{/if}
		</g>

		{#if sleeping}
			<text x="152" y="42" fill="#f5b21f" font-size="24" font-weight="700" font-family="ui-monospace, monospace" class="cat-zzz">zZ</text>
		{/if}
	</svg>
{:else}
	<svg
		viewBox="0 0 200 200"
		width={size}
		height={size}
		class="glaring-cat-svg select-none {animated ? 'is-anim' : ''} {alerting ? 'is-alert' : ''} {cls}"
		aria-hidden="true"
	>
		<rect width="200" height="200" rx="44" fill="#f3f1ec" />
		<g class="cat-body" transform="translate(100 112) scale(2.05)">
			<path
				d="M-40 4L-38 -46L-14 -28Q0 -33 14 -28L38 -46L40 4Q40 36 0 36Q-40 36 -40 4Z"
				fill="#17181d"
				stroke="#17181d"
				stroke-width="5"
				stroke-linejoin="round"
			/>
			<g class="cat-eyes">
				<g transform="translate(-17 2)">
					<circle r="11.5" fill="#f5b21f" />
					<ellipse rx="3.22" ry="7.82" cx={px} cy={1.38 + py} fill="#17181d" />
					<path d="M-13.5 -13.5H13.5V-7.475L-13.5 -0.575Z" fill="#17181d" />
				</g>
				<g transform="translate(17 2)">
					<circle r="11.5" fill="#f5b21f" />
					<ellipse rx="3.22" ry="7.82" cx={px} cy={1.38 + py} fill="#17181d" />
					<path d="M-13.5 -13.5H13.5V-0.575L-13.5 -7.475Z" fill="#17181d" />
				</g>
			</g>
		</g>
	</svg>
{/if}

<style>
	.glaring-cat-svg {
		filter: drop-shadow(0 0 6px rgba(245, 178, 31, 0.35));
		transition: transform 0.2s ease;
	}
	.glaring-cat-svg.is-flip {
		transform: scaleX(-1);
	}
	.is-anim .cat-eyes {
		transform-box: fill-box;
		transform-origin: center;
		animation: catBlink 4.6s infinite;
	}
	.is-anim .cat-tail {
		transform-origin: 138px 148px;
		animation: catTail 2.4s infinite ease-in-out;
	}
	.is-stalk .cat-tail,
	.is-attack .cat-tail {
		animation-duration: 0.45s;
	}
	.is-walk .cat-body {
		transform-box: fill-box;
		transform-origin: center bottom;
		animation: catWalk 0.22s infinite alternate ease-in-out;
	}
	.is-stalk:not(.is-walk) .cat-body {
		transform-box: fill-box;
		transform-origin: center bottom;
		animation: catStalkWiggle 0.32s infinite alternate ease-in-out;
	}
	.is-attack .cat-body {
		transform-box: fill-box;
		transform-origin: center bottom;
		animation: catPounce 0.28s infinite alternate ease-in-out;
	}
	.is-attack .swipe-l {
		transform-origin: 74px 156px;
		animation: catSwipeL 0.26s infinite alternate ease-in-out;
	}
	.is-attack .swipe-r {
		transform-origin: 122px 156px;
		animation: catSwipeR 0.26s infinite alternate-reverse ease-in-out;
	}
	.is-walk .paw-l {
		animation: catPaw 0.22s infinite alternate ease-in-out;
	}
	.is-walk .paw-r {
		animation: catPaw 0.22s infinite alternate-reverse ease-in-out;
	}
	.is-alert .cat-body {
		transform-box: fill-box;
		transform-origin: center bottom;
		animation: catHop 0.45s ease-in-out 2;
	}
	.is-groom-paw .groom-paw {
		transform-origin: 72px 152px;
		animation: catWashPaw 0.65s infinite ease-in-out;
	}
	.is-groom-butt .cat-head {
		animation: catLickButt 0.55s infinite alternate ease-in-out;
	}
	.is-groom-butt .leg-up {
		transform-origin: 126px 154px;
		animation: catLegWiggle 1.3s infinite ease-in-out;
	}
	.cat-tongue {
		transform-box: fill-box;
		transform-origin: center top;
		animation: catTongue 0.55s infinite alternate ease-in-out;
	}
	.cat-zzz {
		animation: catZzz 2.2s infinite ease-in-out;
	}

	@keyframes catBlink {
		0%,
		92%,
		100% {
			transform: scaleY(1);
		}
		95% {
			transform: scaleY(0.08);
		}
	}
	@keyframes catTail {
		0%,
		100% {
			transform: rotate(-7deg);
		}
		50% {
			transform: rotate(12deg);
		}
	}
	@keyframes catWalk {
		from {
			transform: translateY(0) rotate(-3deg);
		}
		to {
			transform: translateY(-4px) rotate(3deg);
		}
	}
	@keyframes catStalkWiggle {
		from {
			transform: translateY(12px) scaleY(0.84) scaleX(1.06) rotate(-3deg);
		}
		to {
			transform: translateY(12px) scaleY(0.84) scaleX(1.06) rotate(3deg);
		}
	}
	@keyframes catPounce {
		from {
			transform: translateY(2px) scale(1.04) rotate(-5deg);
		}
		to {
			transform: translateY(-7px) scale(1.1) rotate(5deg);
		}
	}
	@keyframes catSwipeL {
		from {
			transform: rotate(-18deg) translateY(4px);
		}
		to {
			transform: rotate(22deg) translateY(-10px);
		}
	}
	@keyframes catSwipeR {
		from {
			transform: rotate(18deg) translateY(4px);
		}
		to {
			transform: rotate(-22deg) translateY(-10px);
		}
	}
	@keyframes catPaw {
		from {
			transform: translateY(0);
		}
		to {
			transform: translateY(-5px);
		}
	}
	@keyframes catHop {
		0%,
		100% {
			transform: translateY(0);
		}
		45% {
			transform: translateY(-8px) scale(1.06);
		}
	}
	@keyframes catWashPaw {
		0%,
		100% {
			transform: rotate(-8deg) translateY(0);
		}
		50% {
			transform: rotate(12deg) translateY(-10px);
		}
	}
	@keyframes catLickButt {
		from {
			transform: translate(106px, 126px) rotate(18deg) scale(1.42);
		}
		to {
			transform: translate(112px, 134px) rotate(30deg) scale(1.42);
		}
	}
	@keyframes catLegWiggle {
		0%,
		100% {
			transform: rotate(-3deg);
		}
		50% {
			transform: rotate(4deg);
		}
	}
	@keyframes catTongue {
		from {
			transform: scaleY(0.5);
		}
		to {
			transform: scaleY(1.15);
		}
	}
	@keyframes catZzz {
		0%,
		100% {
			opacity: 0.35;
			transform: translate(0, 0);
		}
		50% {
			opacity: 1;
			transform: translate(4px, -6px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.glaring-cat-svg,
		.glaring-cat-svg * {
			animation: none !important;
			transition: none !important;
		}
	}
</style>
