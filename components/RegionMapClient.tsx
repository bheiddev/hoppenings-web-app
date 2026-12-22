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

        // Tooltip sizing
        const label = pin.name.toUpperCase()
        const subtitle =
          pin.breweryCount > 0
            ? `${pin.breweryCount} breweries${pin.eventCount > 0 ? ` · ${pin.eventCount} tonight` : ''}`
            : ''
        const tooltipW = Math.max(
          label.length * 7.2 + 24,
          subtitle.length * 5.4 + 24,
          140,
        )
        // Taller when there's a subtitle line
        const tooltipH = subtitle ? 40 : 22
        const tooltipTop = y - tooltipH - 18  // 18px gap above pin top (r=7 + 11px)

        return (
          <g key={pin.slug}>
            {/* Hover tooltip */}
            {isHovered && !isLoading && (
              <g style={{ pointerEvents: 'none' }}>
                <rect
                  x={x - tooltipW / 2}
                  y={tooltipTop}
                  width={tooltipW}
                  height={tooltipH}
                  rx={4}
                  fill="rgba(26,10,10,0.95)"
                  stroke={Colors.accent}
                  strokeWidth={0.75}
                />
                {/* Downward-pointing triangle connector */}
                <polygon
                  points={`${x - 5},${tooltipTop + tooltipH} ${x + 5},${tooltipTop + tooltipH} ${x},${tooltipTop + tooltipH + 7}`}
                  fill="rgba(26,10,10,0.95)"
                />
                {/* Region name */}
                <text
                  x={x}
                  y={tooltipTop + (subtitle ? 14 : 15)}
                  textAnchor="middle"
                  fill="white"
                  fontSize={9.5}
                  fontFamily="var(--font-fjalla-one), sans-serif"
                  letterSpacing="0.08em"
                >
                  {label}
                </text>
                {/* Brewery + event counts */}
                {subtitle && (
                  <text
                    x={x}
                    y={tooltipTop + 29}
                    textAnchor="middle"
                    fill={Colors.accent}
                    fontSize={7.5}
                    fontFamily="var(--font-be-vietnam-pro), sans-serif"
                    letterSpacing="0.03em"
                  >
                    {subtitle}
                  </text>
                )}
              </g>
            )}

            {/* Loading pinwheel — replaces the pin circle while navigating */}
            {isLoading ? (
              <g style={{ pointerEvents: 'none' }}>
                {/* Dim background disc */}
                <circle
                  cx={x} cy={y} r={10}
                  fill={Colors.primaryDark}
                  fillOpacity={0.55}
                />
                {/* Spinning arc */}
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
              /* Normal pin circle */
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
