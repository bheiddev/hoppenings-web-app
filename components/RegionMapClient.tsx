'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  ComposableMap,
  Geographies,
  Geography,
  useMapContext,
} from 'react-simple-maps'
import { Colors } from '@/lib/colors'

const GEO_URL = '/us-states-10m.json'

export type RegionPin = {
  slug: string
  name: string
  lat: number
  lng: number
  breweryCount: number
  eventCount: number
  happyHourCount: number
  topRelease?: { beerName: string; breweryName: string }
}

/** Truncate a string to maxLen chars, adding ellipsis if cut. */
function trunc(s: string, maxLen: number): string {
  return s.length <= maxLen ? s : s.slice(0, maxLen - 1) + '…'
}

/**
 * Build the lines shown inside the hover tooltip.
 * Returns an array of { text, fill, fontSize, fontFamily, letterSpacing }.
 */
function buildTooltipLines(pin: RegionPin) {
  type Line = { text: string; fill: string; fontSize: number; fontFamily: string; letterSpacing: string }
  const lines: Line[] = []

  // Line 1 — region name
  lines.push({
    text: pin.name.toUpperCase(),
    fill: '#ffffff',
    fontSize: 10,
    fontFamily: 'var(--font-fjalla-one), sans-serif',
    letterSpacing: '0.08em',
  })

  // Line 2 — activity summary
  const activityParts: string[] = []
  if (pin.eventCount > 0) activityParts.push(`${pin.eventCount} ${pin.eventCount === 1 ? 'event' : 'events'}`)
  if (pin.happyHourCount > 0) activityParts.push(`${pin.happyHourCount} happy ${pin.happyHourCount === 1 ? 'hour' : 'hours'}`)
  if (activityParts.length > 0) {
    lines.push({
      text: activityParts.join(' & ') + ' tonight',
      fill: Colors.accent,
      fontSize: 7.5,
      fontFamily: 'var(--font-be-vietnam-pro), sans-serif',
      letterSpacing: '0.02em',
    })
  }

  // Line 3 — beer release highlight
  if (pin.topRelease) {
    const beer = trunc(pin.topRelease.beerName, 22)
    const brewery = trunc(pin.topRelease.breweryName, 20)
    lines.push({
      text: `${beer} hits taps at ${brewery}`,
      fill: 'rgba(249,247,242,0.65)',
      fontSize: 7,
      fontFamily: 'var(--font-be-vietnam-pro), sans-serif',
      letterSpacing: '0.01em',
    })
  }

  return lines
}

function RegionUSMapInner({ pins }: { pins: RegionPin[] }) {
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null)
  const [loadingSlug, setLoadingSlug] = useState<string | null>(null)
  const router = useRouter()

  function handleNavigate(slug: string) {
    setLoadingSlug(slug)
    router.push(`/${slug}`)
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <ComposableMap
        projection="geoAlbersUsa"
        style={{ width: '100%', height: '100%' }}
      >
        <Geographies geography={GEO_URL}>
          {({ geographies, outline, borders }) => (
            <>
              {geographies.map((geo) => (
                <Geography
                  key={geo.rsmKey}
                  geography={geo}
                  fill="rgba(93, 37, 37, 0.4)"
                  stroke="none"
                  style={{ outline: 'none' }}
                />
              ))}

              {borders?.svgPath && (
                <path
                  d={borders.svgPath}
                  fill="none"
                  stroke="rgba(255,255,255,0.2)"
                  strokeWidth={0.5}
                  strokeLinejoin="round"
                />
              )}

              {outline?.svgPath && (
                <path
                  d={outline.svgPath}
                  fill="none"
                  stroke={Colors.accent}
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                />
              )}
            </>
          )}
        </Geographies>

        <PinLayer
          pins={pins}
          hoveredSlug={hoveredSlug}
          loadingSlug={loadingSlug}
          onHover={setHoveredSlug}
          onNavigate={handleNavigate}
        />
      </ComposableMap>
    </div>
  )
}

function PinLayer({
  pins,
  hoveredSlug,
  loadingSlug,
  onHover,
  onNavigate,
}: {
  pins: RegionPin[]
  hoveredSlug: string | null
  loadingSlug: string | null
  onHover: (slug: string | null) => void
  onNavigate: (slug: string) => void
}) {
  const { projection } = useMapContext()

  return (
    <g>
      {pins.map((pin) => {
        const coords = projection([pin.lng, pin.lat])
        if (!coords) return null
        const [x, y] = coords
        const isHovered = pin.slug === hoveredSlug
        const isLoading = pin.slug === loadingSlug

        // Build tooltip content
        const lines = buildTooltipLines(pin)

        // Estimate tooltip width from the longest line
        // (rough px-per-char at the given fontSize, plus horizontal padding)
        const estimatedWidths = lines.map(({ text, fontSize }) => text.length * fontSize * 0.62 + 28)
        const tooltipW = Math.max(140, ...estimatedWidths)

        // Height: top padding (10) + lines (each 13px) + bottom padding (8)
        const tooltipH = 18 + lines.length * 13
        const tooltipTop = y - tooltipH - 18 // 18px gap above pin top (r=7 + 11px)

        return (
          <g key={pin.slug}>
            {/* Hover tooltip */}
            {isHovered && !isLoading && (
              <g style={{ pointerEvents: 'none' }}>
                {/* Card background */}
                <rect
                  x={x - tooltipW / 2}
                  y={tooltipTop}
                  width={tooltipW}
                  height={tooltipH}
                  rx={5}
                  fill="rgba(22,8,8,0.96)"
                  stroke={Colors.accent}
                  strokeWidth={0.75}
                />
                {/* Thin accent bar along the top */}
                <rect
                  x={x - tooltipW / 2}
                  y={tooltipTop}
                  width={tooltipW}
                  height={3}
                  rx={4}
                  fill={Colors.accent}
                  fillOpacity={0.7}
                />
                {/* Downward-pointing triangle connector */}
                <polygon
                  points={`${x - 5},${tooltipTop + tooltipH} ${x + 5},${tooltipTop + tooltipH} ${x},${tooltipTop + tooltipH + 7}`}
                  fill="rgba(22,8,8,0.96)"
                />

                {/* Text lines */}
                {lines.map((line, i) => (
                  <text
                    key={i}
                    x={x}
                    y={tooltipTop + 10 + (i + 1) * 13}
                    textAnchor="middle"
                    fill={line.fill}
                    fontSize={line.fontSize}
                    fontFamily={line.fontFamily}
                    letterSpacing={line.letterSpacing}
                  >
                    {line.text}
                  </text>
                ))}
              </g>
            )}

            {/* Loading pinwheel */}
            {isLoading ? (
              <g style={{ pointerEvents: 'none' }}>
                <circle cx={x} cy={y} r={10} fill={Colors.primaryDark} fillOpacity={0.55} />
                <circle
                  cx={x} cy={y} r={7}
                  fill="none"
                  stroke={Colors.accent}
                  strokeWidth={2.5}
                  strokeDasharray="21 23"
                  strokeLinecap="round"
                >
                  <animateTransform
                    attributeName="transform"
                    type="rotate"
                    values={`0 ${x} ${y};360 ${x} ${y}`}
                    dur="0.65s"
                    repeatCount="indefinite"
                  />
                </circle>
              </g>
            ) : (
              <circle
                cx={x}
                cy={y}
                r={isHovered ? 7 : 4.5}
                fill={Colors.accent}
                stroke={isHovered ? '#fff' : 'rgba(255,255,255,0.55)'}
                strokeWidth={isHovered ? 2 : 1.5}
                style={{ cursor: 'pointer', transition: 'r 0.15s ease, stroke-width 0.15s ease' }}
                onMouseEnter={() => onHover(pin.slug)}
                onMouseLeave={() => onHover(null)}
                onClick={() => onNavigate(pin.slug)}
              />
            )}
          </g>
        )
      })}
    </g>
  )
}

export function RegionMapClient({
  pins,
  className = 'h-[320px] w-full lg:h-full',
}: {
  pins: RegionPin[]
  className?: string
}) {
  if (pins.length === 0) return null

  return (
    <div className={className}>
      <RegionUSMapInner pins={pins} />
    </div>
  )
}
