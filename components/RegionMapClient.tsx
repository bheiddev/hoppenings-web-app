'use client'

import { useState, useCallback } from 'react'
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
  timezone: string
  breweryCount: number
  eventCount: number
  happyHourCount: number
  releaseCount: number
  spotlightEvent: string | null
}

// ─── Pin layer (inside ComposableMap for useMapContext) ───────────────────────

function PinLayer({
  pins,
  hoveredSlug,
  loadingSlug,
  onHoverChange,
  onNavigate,
}: {
  pins: RegionPin[]
  hoveredSlug: string | null
  loadingSlug: string | null
  onHoverChange: (slug: string | null) => void
  onNavigate: (slug: string) => void
}) {
  const { projection } = useMapContext()

  const projected = pins.flatMap((pin) => {
    const coords = projection([pin.lng, pin.lat])
    if (!coords) return []
    return [{ pin, x: coords[0], y: coords[1] }]
  })

  return (
    <g>
      {projected.map(({ pin, x, y }) => {
        const isLoading = pin.slug === loadingSlug
        const isHovered = pin.slug === hoveredSlug

        if (isLoading) {
          return (
            <g key={pin.slug} style={{ pointerEvents: 'none' }}>
              <circle cx={x} cy={y} r={10} fill={Colors.primaryDark} fillOpacity={0.3} />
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
          )
        }

        return (
          <g
            key={pin.slug}
            style={{ cursor: 'pointer' }}
            onClick={() => onNavigate(pin.slug)}
            onMouseEnter={() => onHoverChange(pin.slug)}
            onMouseLeave={() => onHoverChange(null)}
          >
            {/* Invisible larger hit area centered on the dot */}
            <circle cx={x} cy={y} r={12} fill="transparent" />
            {/* Visible dot */}
            <circle
              cx={x} cy={y} r={isHovered ? 6 : 4}
              fill={isHovered ? Colors.accent : Colors.primaryDark}
              stroke={Colors.accent}
              strokeWidth={1.5}
              style={{ transition: 'r 0.12s ease, fill 0.12s ease' }}
            />
          </g>
        )
      })}
    </g>
  )
}

// ─── Main map component ───────────────────────────────────────────────────────

function RegionUSMapInner({
  pins,
  hoveredSlug,
  onHoverChange,
}: {
  pins: RegionPin[]
  hoveredSlug: string | null
  onHoverChange: (slug: string | null) => void
}) {
  const [loadingSlug, setLoadingSlug] = useState<string | null>(null)
  const router = useRouter()

  const handleNavigate = useCallback((slug: string) => {
    setLoadingSlug(slug)
    router.push(`/${slug}`)
  }, [router])

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <ComposableMap
        projection="geoMercator"
        projectionConfig={{ center: [-105.55, 39.0], scale: 5500 }}
        style={{ width: '100%', height: '100%' }}
      >
        <defs>
          <pattern id="co-hatch" patternUnits="userSpaceOnUse" width="10" height="10" patternTransform="rotate(45 0 0)">
            <line x1="0" y1="0" x2="0" y2="10" stroke="rgba(85,45,8,0.05)" strokeWidth="1.2" />
          </pattern>
          <filter id="co-rough" x="-8%" y="-8%" width="116%" height="116%">
            <feTurbulence type="turbulence" baseFrequency="0.012" numOctaves="3" seed="8" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="4" xChannelSelector="R" yChannelSelector="G" />
          </filter>
          <filter id="co-shadow" x="-15%" y="-15%" width="130%" height="130%">
            <feDropShadow dx="6" dy="9" stdDeviation="10" floodColor="rgba(25,8,0,0.55)" floodOpacity="1" />
          </filter>
        </defs>

        <Geographies geography={GEO_URL}>
          {({ geographies }) => {
            const co = geographies.find(geo => geo.properties?.name === 'Colorado')
            return (
              <>
                {co && (
                  <Geography geography={co} fill="#D8CEBC" stroke="none"
                    filter="url(#co-shadow)" style={{ outline: 'none', pointerEvents: 'none' }} />
                )}
                {co && (
                  <Geography geography={co} fill="#D8CEBC" stroke="none"
                    style={{ outline: 'none', pointerEvents: 'none' }} />
                )}
                {co && (
                  <Geography geography={co} fill="url(#co-hatch)" stroke="none"
                    style={{ outline: 'none', pointerEvents: 'none' }} />
                )}
                {co && (
                  <Geography geography={co} fill="none" stroke="#5C3212" strokeWidth={2.5}
                    filter="url(#co-rough)" style={{ outline: 'none', pointerEvents: 'none' }} />
                )}
              </>
            )
          }}
        </Geographies>

        {/* COLORADO label — center of state */}
        <text
          x="50%" y="62%"
          textAnchor="middle"
          dominantBaseline="middle"
          style={{
            fill: 'rgba(55,25,5,0.4)',
            stroke: 'rgba(216,206,188,0.65)',
            strokeWidth: '6px',
            paintOrder: 'stroke',
            fontFamily: 'var(--font-fjalla-one), serif',
            fontSize: '28px',
            letterSpacing: '0.45em',
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        >
          COLORADO
        </text>

        <PinLayer
          pins={pins}
          hoveredSlug={hoveredSlug}
          loadingSlug={loadingSlug}
          onHoverChange={onHoverChange}
          onNavigate={handleNavigate}
        />
      </ComposableMap>
    </div>
  )
}

// ─── Public export ────────────────────────────────────────────────────────────

export function RegionMapClient({
  pins,
  hoveredSlug = null,
  onHoverChange,
  className = 'h-[320px] w-full lg:h-full',
}: {
  pins: RegionPin[]
  hoveredSlug?: string | null
  onHoverChange?: (slug: string | null) => void
  className?: string
}) {
  const internalHovered = useState<string | null>(null)
  const hovered = onHoverChange !== undefined ? hoveredSlug : internalHovered[0]
  const setHovered = onHoverChange !== undefined ? onHoverChange : internalHovered[1]

  if (pins.length === 0) return null

  return (
    <div className={className}>
      <RegionUSMapInner
        pins={pins}
        hoveredSlug={hovered}
        onHoverChange={setHovered}
      />
    </div>
  )
}
