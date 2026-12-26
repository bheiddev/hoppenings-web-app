'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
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
}

function localTimeStr(timezone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  }).format(new Date())
}


type ProjectionData = {
  mapWidth: number
  mapHeight: number
  projected: { slug: string; x: number; y: number }[]
}

// ─── Tooltip overlay ─────────────────────────────────────────────────────────

function HoverTooltip({ pin }: { pin: RegionPin | null }) {
  const [timeStr, setTimeStr] = useState('')

  useEffect(() => {
    if (!pin) return
    setTimeStr(localTimeStr(pin.timezone))
    const id = setInterval(() => setTimeStr(localTimeStr(pin.timezone)), 15_000)
    return () => clearInterval(id)
  }, [pin?.slug, pin?.timezone])

  const visible = !!pin

  const activityParts: string[] = []
  if (pin) {
    if (pin.eventCount > 0)
      activityParts.push(`${pin.eventCount} ${pin.eventCount === 1 ? 'event' : 'events'}`)
    if (pin.happyHourCount > 0)
      activityParts.push(`${pin.happyHourCount} happy ${pin.happyHourCount === 1 ? 'hour' : 'hours'}`)
    if (pin.releaseCount > 0)
      activityParts.push(`${pin.releaseCount} ${pin.releaseCount === 1 ? 'release' : 'releases'}`)
  }

  return (
    <div
      style={{
        position: 'absolute',
        top: 24,
        left: 24,
        maxWidth: 'min(500px, 68%)',
        pointerEvents: 'none',
        opacity: visible ? 1 : 0,
        transform: visible ? 'translateY(0)' : 'translateY(-10px)',
        transition: 'opacity 0.22s ease, transform 0.22s ease',
        zIndex: 20,
      }}
    >
      {/* Card */}
      <div
        style={{
          backgroundColor: 'rgba(36, 10, 0, 0.96)',
          borderRadius: 10,
          border: '1px solid rgba(248,199,1,0.3)',
          overflow: 'hidden',
          boxShadow: '0 12px 40px rgba(0,0,0,0.6)',
        }}
      >
        {/* Gold top bar */}
        <div style={{ height: 3, backgroundColor: Colors.accent }} />

        <div style={{ padding: '18px 26px 22px' }}>
          {/* Region | time */}
          <div
            style={{
              color: 'rgba(249,247,242,0.9)',
              fontFamily: 'var(--font-fjalla-one), sans-serif',
              fontSize: 'clamp(13px, 1.6vw, 20px)',
              letterSpacing: '0.07em',
              lineHeight: 1.25,
              marginBottom: 8,
              whiteSpace: 'nowrap',
            }}
          >
            {pin?.name.toUpperCase()}{timeStr ? ` | ${timeStr}` : ''}
          </div>

          {/* Brewery count */}
          <div
            style={{
              color: Colors.accent,
              fontFamily: 'var(--font-fjalla-one), sans-serif',
              fontSize: 'clamp(20px, 2.6vw, 32px)',
              lineHeight: 1.15,
              marginBottom: 10,
            }}
          >
            {pin?.breweryCount ?? ''} {pin?.breweryCount === 1 ? 'brewery' : 'breweries'}
          </div>

          {/* Activity counts */}
          {activityParts.length > 0 && (
            <div
              style={{
                color: 'rgba(249,247,242,0.6)',
                fontFamily: 'var(--font-be-vietnam-pro), sans-serif',
                fontSize: 'clamp(12px, 1.4vw, 17px)',
                lineHeight: 1.4,
              }}
            >
              {activityParts.join(' · ')}
            </div>
          )}
        </div>
      </div>

      {/* Downward caret */}
      <div
        style={{
          width: 0,
          height: 0,
          borderLeft: '9px solid transparent',
          borderRight: '9px solid transparent',
          borderTop: '11px solid rgba(36, 10, 0, 0.96)',
          marginLeft: 44,
        }}
      />
    </div>
  )
}

// ─── Pin layer (inside ComposableMap for useMapContext) ───────────────────────

function PinLayer({
  pins,
  hoveredSlug,
  loadingSlug,
  isDragging,
  onHover,
  onNavigate,
  onProjectionReady,
}: {
  pins: RegionPin[]
  hoveredSlug: string | null
  loadingSlug: string | null
  isDragging: boolean
  onHover: (slug: string | null) => void
  onNavigate: (slug: string) => void
  onProjectionReady: (data: ProjectionData) => void
}) {
  const { projection, width, height } = useMapContext()

  const projected = pins.flatMap((pin) => {
    const coords = projection([pin.lng, pin.lat])
    if (!coords) return []
    return [{ pin, x: coords[0], y: coords[1] }]
  })

  // Report projection data upward once pins are projected
  const reportedRef = useRef(false)
  useEffect(() => {
    if (projected.length > 0 && !reportedRef.current) {
      reportedRef.current = true
      onProjectionReady({
        mapWidth: width,
        mapHeight: height,
        projected: projected.map(({ pin, x, y }) => ({ slug: pin.slug, x, y })),
      })
    }
  })

  return (
    <g>
      {projected.map(({ pin, x, y }) => {
        const isHovered = pin.slug === hoveredSlug
        const isLoading = pin.slug === loadingSlug

        if (isLoading) {
          return (
            <g key={pin.slug} style={{ pointerEvents: 'none' }}>
              <circle cx={x} cy={y} r={10} fill={Colors.primaryDark} fillOpacity={0.3} />
              <circle
                cx={x} cy={y} r={7}
                fill="none"
                stroke={Colors.primaryDark}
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
          <circle
            key={pin.slug}
            cx={x}
            cy={y}
            r={isHovered ? 10 : 5}
            fill={Colors.primaryDark}
            stroke={Colors.accent}
            strokeWidth={isHovered ? 3 : 1.5}
            style={{
              cursor: isDragging ? 'grabbing' : 'pointer',
              transition: 'r 0.2s ease, stroke-width 0.2s ease',
            }}
            onMouseEnter={() => { if (!isDragging) onHover(pin.slug) }}
            onClick={() => { if (!isDragging) onNavigate(pin.slug) }}
          />
        )
      })}
    </g>
  )
}

// ─── Main map component ───────────────────────────────────────────────────────

function RegionUSMapInner({ pins }: { pins: RegionPin[] }) {
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null)
  const [loadingSlug, setLoadingSlug] = useState<string | null>(null)
  const router = useRouter()

  const handleHover = useCallback((slug: string | null) => {
    setHoveredSlug(slug)
  }, [])

  function handleNavigate(slug: string) {
    setLoadingSlug(slug)
    router.push(`/${slug}`)
  }

  const hoveredPin = hoveredSlug ? (pins.find(p => p.slug === hoveredSlug) ?? null) : null

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        cursor: hoveredSlug ? 'pointer' : 'default',
      }}
    >
      {/* HTML tooltip overlay */}
      <HoverTooltip pin={hoveredPin} />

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
                  fill="#DDD3B8"
                  stroke="none"
                  style={{ outline: 'none' }}
                />
              ))}

              {borders?.svgPath && (
                <path
                  d={borders.svgPath}
                  fill="none"
                  stroke="rgba(58, 21, 21, 0.18)"
                  strokeWidth={0.5}
                  strokeLinejoin="round"
                />
              )}

              {outline?.svgPath && (
                <path
                  d={outline.svgPath}
                  fill="none"
                  stroke={Colors.primaryDark}
                  strokeWidth={2}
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
          isDragging={false}
          onHover={handleHover}
          onNavigate={handleNavigate}
          onProjectionReady={() => {}}
        />
      </ComposableMap>

    </div>
  )
}

// ─── Public export ────────────────────────────────────────────────────────────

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
