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
            onMouseLeave={() => onHover(null)}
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
        projection="geoMercator"
        projectionConfig={{ center: [-105.55, 39.0], scale: 5500 }}
        style={{ width: '100%', height: '100%' }}
      >
        <defs>
          {/* Diagonal hatch lines — cartographic engraving texture */}
          <pattern id="co-hatch" patternUnits="userSpaceOnUse" width="10" height="10" patternTransform="rotate(45 0 0)">
            <line x1="0" y1="0" x2="0" y2="10" stroke="rgba(85,45,8,0.11)" strokeWidth="1.2" />
          </pattern>
          {/* Hand-drawn border — displaces only the stroke pixels */}
          <filter id="co-rough" x="-8%" y="-8%" width="116%" height="116%">
            <feTurbulence type="turbulence" baseFrequency="0.012" numOctaves="3" seed="8" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="4" xChannelSelector="R" yChannelSelector="G" />
          </filter>
          {/* Warm sepia drop shadow behind Colorado */}
          <filter id="co-shadow" x="-15%" y="-15%" width="130%" height="130%">
            <feDropShadow dx="6" dy="9" stdDeviation="10" floodColor="rgba(25,8,0,0.55)" floodOpacity="1" />
          </filter>
        </defs>

        <Geographies geography={GEO_URL}>
          {({ geographies }) => {
            const co = geographies.find(geo => geo.properties?.name === 'Colorado')
            const others = geographies.filter(geo => geo.properties?.name !== 'Colorado')
            return (
              <>
                {/* Surrounding states — muted, viewport clips to neighbors */}
                {others.map(geo => (
                  <Geography
                    key={geo.rsmKey}
                    geography={geo}
                    fill="#8C857A"
                    stroke="rgba(58,21,21,0.25)"
                    strokeWidth={0.6}
                    style={{ outline: 'none', pointerEvents: 'none' }}
                  />
                ))}

                {/* Colorado: drop shadow (behind fill) */}
                {co && (
                  <Geography geography={co} fill="#C8A878" stroke="none"
                    filter="url(#co-shadow)" style={{ outline: 'none', pointerEvents: 'none' }} />
                )}
                {/* Colorado: parchment base fill */}
                {co && (
                  <Geography geography={co} fill="#C8A878" stroke="none"
                    style={{ outline: 'none', pointerEvents: 'none' }} />
                )}
                {/* Colorado: hatch texture overlay */}
                {co && (
                  <Geography geography={co} fill="url(#co-hatch)" stroke="none"
                    style={{ outline: 'none', pointerEvents: 'none' }} />
                )}
                {/* Colorado: rough hand-drawn border (stroke only, fill transparent) */}
                {co && (
                  <Geography geography={co} fill="none" stroke="#5C3212" strokeWidth={2.5}
                    filter="url(#co-rough)" style={{ outline: 'none', pointerEvents: 'none' }} />
                )}
              </>
            )
          }}
        </Geographies>

        {/* State label — faint, wide-tracked, old-map cartography style */}
        <text
          x="50%" y="52%"
          textAnchor="middle"
          dominantBaseline="middle"
          style={{
            fill: 'rgba(55,25,5,0.28)',
            fontFamily: 'var(--font-fjalla-one), serif',
            fontSize: '34px',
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
