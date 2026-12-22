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
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null)
  const router = useRouter()

  const selected = pins.find((p) => p.slug === selectedSlug) ?? null

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <ComposableMap
        projection="geoAlbersUsa"
        style={{ width: '100%', height: '100%' }}
      >
        <Geographies geography={GEO_URL}>
          {({ geographies, outline, borders }) => (
            <>
              {/* State fills — dark maroon, subtle */}
              {geographies.map((geo) => (
                <Geography
                  key={geo.rsmKey}
                  geography={geo}
                  fill="rgba(93, 37, 37, 0.4)"
                  stroke="none"
                  style={{ outline: 'none' }}
                />
              ))}

              {/* State borders — white, fine */}
              {borders?.svgPath && (
                <path
                  d={borders.svgPath}
                  fill="none"
                  stroke="rgba(255,255,255,0.2)"
                  strokeWidth={0.5}
                  strokeLinejoin="round"
                />
              )}

              {/* Country outline — gold, clearly visible */}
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

        {/* Region pins — rendered as SVG circles at projected coordinates */}
        {/* We use a custom SVG approach via useMapContext to project lat/lng */}
        <PinLayer pins={pins} selectedSlug={selectedSlug} onSelect={setSelectedSlug} />
      </ComposableMap>

      {/* Info popup — HTML overlay, centered at bottom */}
      {selected && (
        <div
          style={{
            position: 'absolute',
            bottom: 20,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(26, 10, 10, 0.95)',
            border: `1px solid ${Colors.accent}`,
            borderRadius: 8,
            padding: '8px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            zIndex: 10,
            whiteSpace: 'nowrap',
          }}
        >
          <span
            style={{
              fontFamily: 'var(--font-fjalla-one)',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: '#fff',
              fontSize: 13,
            }}
          >
            {selected.name}
          </span>
          <button
            onClick={() => router.push(`/${selected.slug}`)}
            style={{
              padding: '3px 10px',
              background: Colors.accent,
              color: '#1a0a0a',
              border: 'none',
              borderRadius: 4,
              fontSize: 11,
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.12em',
              cursor: 'pointer',
              fontFamily: 'var(--font-be-vietnam-pro)',
            }}
          >
            Explore →
          </button>
          <button
            onClick={() => setSelectedSlug(null)}
            style={{
              background: 'none',
              border: 'none',
              color: 'rgba(255,255,255,0.45)',
              cursor: 'pointer',
              fontSize: 18,
              lineHeight: 1,
              padding: 0,
            }}
            aria-label="Close"
          >
            ×
          </button>
        </div>
      )}
    </div>
  )
}

function PinLayer({
  pins,
  selectedSlug,
  onSelect,
}: {
  pins: RegionPin[]
  selectedSlug: string | null
  onSelect: (slug: string | null) => void
}) {
  const { projection } = useMapContext()

  return (
    <g>
      {pins.map((pin) => {
        const coords = projection([pin.lng, pin.lat])
        if (!coords) return null
        const [x, y] = coords
        const isSelected = pin.slug === selectedSlug
        return (
          <circle
            key={pin.slug}
            cx={x}
            cy={y}
            r={isSelected ? 6 : 4}
            fill={Colors.accent}
            stroke={isSelected ? '#fff' : 'rgba(255,255,255,0.6)'}
            strokeWidth={1.5}
            style={{ cursor: 'pointer', transition: 'r 0.15s ease' }}
            onClick={() => onSelect(isSelected ? null : pin.slug)}
          />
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
