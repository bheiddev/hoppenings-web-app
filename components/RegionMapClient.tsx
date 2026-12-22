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
}

function RegionUSMapInner({ pins }: { pins: RegionPin[] }) {
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null)
  const router = useRouter()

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
          onHover={setHoveredSlug}
          onNavigate={(slug) => router.push(`/${slug}`)}
        />
      </ComposableMap>
    </div>
  )
}

function PinLayer({
  pins,
  hoveredSlug,
  onHover,
  onNavigate,
}: {
  pins: RegionPin[]
  hoveredSlug: string | null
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
        const label = pin.name.toUpperCase()
        // Rough width estimate: ~6.5px per char at fontSize=9, plus 20px padding
        const tooltipW = Math.max(64, label.length * 6.5 + 20)

        return (
          <g key={pin.slug}>
            {/* Hover tooltip — appears above the pin */}
            {isHovered && (
              <g style={{ pointerEvents: 'none' }}>
                <rect
                  x={x - tooltipW / 2}
                  y={y - 36}
                  width={tooltipW}
                  height={18}
                  rx={3}
                  fill="rgba(26,10,10,0.93)"
                  stroke={Colors.accent}
                  strokeWidth={0.75}
                />
                {/* Small downward-pointing triangle */}
                <polygon
                  points={`${x - 4},${y - 18} ${x + 4},${y - 18} ${x},${y - 12}`}
                  fill="rgba(26,10,10,0.93)"
                />
                <text
                  x={x}
                  y={y - 22}
                  textAnchor="middle"
                  fill="white"
                  fontSize={9}
                  fontFamily="var(--font-fjalla-one), sans-serif"
                  letterSpacing="0.09em"
                >
                  {label}
                </text>
              </g>
            )}

            {/* Pin circle */}
            <circle
              cx={x}
              cy={y}
              r={isHovered ? 7 : 4.5}
              fill={isHovered ? Colors.accent : Colors.accent}
              stroke={isHovered ? '#fff' : 'rgba(255,255,255,0.55)'}
              strokeWidth={isHovered ? 2 : 1.5}
              style={{ cursor: 'pointer', transition: 'r 0.15s ease, stroke-width 0.15s ease' }}
              onMouseEnter={() => onHover(pin.slug)}
              onMouseLeave={() => onHover(null)}
              onClick={() => onNavigate(pin.slug)}
            />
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
