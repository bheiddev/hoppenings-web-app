'use client'

/**
 * BeerGlassLoader — animated SVG pint glass that fills with beer.
 * Uses pure SVG SMIL animations (no CSS/JS required after mount).
 * Safe to render server-side; animations begin on the client automatically.
 */
export function BeerGlassLoader({ label }: { label?: string }) {
  // All coordinates in a 160×240 viewBox.
  // Glass outer: trapezoid wider at top (116px) tapering to 80px at bottom.
  // Interior clip path is inset ~4px from the outer walls.

  const fillDur = '3.2s'
  // y/height keyframes: empty → full → hold → drain
  const yValues     = '214;36;36;214'
  const heightValues = '0;178;178;0'
  const keyTimes    = '0;0.60;0.82;1'
  const keySplines  = '0.4 0 0.2 1; 0 0 1 1; 0.6 0 1 0.4'

  // Foam opacity: appears when full, fades when draining
  const foamOpacity = '0;0;0.92;0.92;0;0'
  const foamTimes   = '0;0.52;0.60;0.82;0.90;1'

  return (
    <div className="flex flex-col items-center gap-4">
      <svg
        viewBox="0 0 160 240"
        width="120"
        height="180"
        aria-label="Loading…"
        role="img"
        overflow="visible"
      >
        <defs>
          {/* Clips the beer fill to the glass interior */}
          <clipPath id="hop-glass-clip">
            <path d="M 26,36 L 43,214 L 117,214 L 134,36 Z" />
          </clipPath>
        </defs>

        {/* ── Beer fill (amber, slides up from bottom) ───────────────── */}
        <g clipPath="url(#hop-glass-clip)">
          {/* Main beer body */}
          <rect x="0" y="214" width="160" height="0" fill="#E8A020" fillOpacity="0.95">
            <animate attributeName="y"      values={yValues}      keyTimes={keyTimes} keySplines={keySplines} calcMode="spline" dur={fillDur} repeatCount="indefinite" />
            <animate attributeName="height" values={heightValues} keyTimes={keyTimes} keySplines={keySplines} calcMode="spline" dur={fillDur} repeatCount="indefinite" />
          </rect>

          {/* Lighter highlight stripe on left of glass */}
          <rect x="30" y="214" width="20" height="0" fill="#F8C701" fillOpacity="0.35">
            <animate attributeName="y"      values={yValues}      keyTimes={keyTimes} keySplines={keySplines} calcMode="spline" dur={fillDur} repeatCount="indefinite" />
            <animate attributeName="height" values={heightValues} keyTimes={keyTimes} keySplines={keySplines} calcMode="spline" dur={fillDur} repeatCount="indefinite" />
          </rect>

          {/* Foam head */}
          <rect x="12" y="36" width="136" height="20" rx="10" fill="rgba(255,255,255,0.93)" opacity="0">
            <animate attributeName="opacity" values={foamOpacity} keyTimes={foamTimes} dur={fillDur} repeatCount="indefinite" />
          </rect>

          {/* Bubble 1 */}
          <circle cx="72" cy="210" r="2.2" fill="rgba(255,255,255,0.45)">
            <animate attributeName="cy"      values="210;55"      dur="2.1s" begin="0.4s"  repeatCount="indefinite" calcMode="ease-in" />
            <animate attributeName="opacity" values="0;0.7;0"     keyTimes="0;0.4;1" dur="2.1s" begin="0.4s"  repeatCount="indefinite" />
          </circle>
          {/* Bubble 2 */}
          <circle cx="88" cy="200" r="1.6" fill="rgba(255,255,255,0.4)">
            <animate attributeName="cy"      values="200;60"      dur="1.8s" begin="0.9s"  repeatCount="indefinite" calcMode="ease-in" />
            <animate attributeName="opacity" values="0;0.6;0"     keyTimes="0;0.4;1" dur="1.8s" begin="0.9s"  repeatCount="indefinite" />
          </circle>
          {/* Bubble 3 */}
          <circle cx="62" cy="195" r="1.9" fill="rgba(255,255,255,0.35)">
            <animate attributeName="cy"      values="195;70"      dur="2.4s" begin="1.5s"  repeatCount="indefinite" calcMode="ease-in" />
            <animate attributeName="opacity" values="0;0.55;0"    keyTimes="0;0.4;1" dur="2.4s" begin="1.5s"  repeatCount="indefinite" />
          </circle>
        </g>

        {/* ── Glass outline (renders on top of fill) ─────────────────── */}
        {/* Left wall */}
        <line x1="22" y1="32" x2="40" y2="218" stroke="rgba(255,255,255,0.75)" strokeWidth="2.5" strokeLinecap="round" />
        {/* Right wall */}
        <line x1="138" y1="32" x2="120" y2="218" stroke="rgba(255,255,255,0.75)" strokeWidth="2.5" strokeLinecap="round" />
        {/* Bottom */}
        <line x1="40" y1="218" x2="120" y2="218" stroke="rgba(255,255,255,0.75)" strokeWidth="2.5" strokeLinecap="round" />
        {/* Top rim */}
        <line x1="22" y1="32" x2="138" y2="32" stroke="rgba(255,255,255,0.55)" strokeWidth="1.5" strokeLinecap="round" />

        {/* ── Handle ─────────────────────────────────────────────────── */}
        <path
          d="M 119,88 C 152,88 158,118 158,140 C 158,165 150,194 119,194"
          fill="none"
          stroke="rgba(255,255,255,0.75)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />

        {/* ── Inner sheen (subtle vertical highlight) ────────────────── */}
        <rect
          x="28" y="40" width="9" height="168"
          rx="4"
          fill="rgba(255,255,255,0.06)"
          clipPath="url(#hop-glass-clip)"
        />
      </svg>

      {label && (
        <p
          className="text-sm font-semibold uppercase tracking-[0.25em] opacity-75"
          style={{ color: '#F8C701', fontFamily: 'var(--font-fjalla-one), sans-serif' }}
        >
          {label}
        </p>
      )}
    </div>
  )
}
