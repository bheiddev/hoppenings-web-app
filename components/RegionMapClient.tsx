'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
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

// ─── Projected pin positions (SVG coords → screen coords) ─────────────────────

type ProjectionData = {
  mapWidth: number
  mapHeight: number
  projected: { slug: string; x: number; y: number }[]
}

// ─── Portal tooltip (position: fixed, escapes SVG context) ───────────────────

function PinTooltip({
  pin,
  projectionData,
  containerRef,
}: {
  pin: RegionPin | null
  projectionData: ProjectionData | null
  containerRef: React.RefObject<HTMLDivElement | null>
}) {
  const tooltipRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number; above: boolean } | null>(null)

  useEffect(() => {
    if (!pin || !projectionData || !containerRef.current) {
      setPos(null)
      return
    }
    const pinData = projectionData.projected.find(p => p.slug === pin.slug)
    if (!pinData) { setPos(null); return }

    const rect = containerRef.current.getBoundingClientRect()
    const screenX = rect.left + (pinData.x / projectionData.mapWidth) * rect.width
    const screenY = rect.top + (pinData.y / projectionData.mapHeight) * rect.height

    const tooltipH = tooltipRef.current?.offsetHeight ?? 120
    const above = screenY - tooltipH - 20 >= 8

    setPos({ x: screenX, y: screenY, above })
  })

  if (!pin || !pos || typeof document === 'undefined') return null

  const tooltipWidth = 260
  const leftEdge = pos.x - tooltipWidth / 2
  const clampedLeft = Math.max(8, Math.min(leftEdge, window.innerWidth - tooltipWidth - 8))
  const top = pos.above ? pos.y - (tooltipRef.current?.offsetHeight ?? 120) - 16 : pos.y + 20

  const eventLine: string[] = []
  if (pin.eventCount > 0) eventLine.push(`${pin.eventCount} ${pin.eventCount === 1 ? 'event' : 'events'}`)
  if (pin.releaseCount > 0) eventLine.push(`${pin.releaseCount} ${pin.releaseCount === 1 ? 'release' : 'releases'}`)
  if (pin.happyHourCount > 0) eventLine.push(`${pin.happyHourCount} happy ${pin.happyHourCount === 1 ? 'hour' : 'hours'}`)

  return createPortal(
    <div
      ref={tooltipRef}
      style={{
        position: 'fixed',
        left: clampedLeft,
        top,
        width: tooltipWidth,
        pointerEvents: 'none',
        zIndex: 9999,
        transition: 'opacity 0.18s ease',
      }}
    >
      <div
        style={{
          backgroundColor: 'rgba(28, 8, 0, 0.97)',
          borderRadius: 10,
          border: '1px solid rgba(248,199,1,0.35)',
          overflow: 'hidden',
          boxShadow: '0 12px 40px rgba(0,0,0,0.65)',
        }}
      >
        <div style={{ height: 3, backgroundColor: Colors.accent }} />
        <div style={{ padding: '14px 20px 16px' }}>
          {/* City name */}
          <div
            style={{
              color: 'rgba(249,247,242,0.95)',
              fontFamily: 'var(--font-fjalla-one), sans-serif',
              fontSize: 'clamp(14px, 1.5vw, 18px)',
              letterSpacing: '0.07em',
              lineHeight: 1.2,
              marginBottom: 6,
            }}
          >
            {pin.name.toUpperCase()}
          </div>

          {/* Events / releases / happy hours */}
          {eventLine.length > 0 && (
            <div
              style={{
                color: Colors.accent,
                fontFamily: 'var(--font-fjalla-one), sans-serif',
                fontSize: 'clamp(12px, 1.3vw, 15px)',
                lineHeight: 1.4,
                marginBottom: 4,
              }}
            >
              {eventLine.join(' · ')}
            </div>
          )}

          {/* Brewery count */}
          <div
            style={{
              color: 'rgba(249,247,242,0.5)',
              fontFamily: 'var(--font-be-vietnam-pro), sans-serif',
              fontSize: 'clamp(11px, 1.1vw, 13px)',
              lineHeight: 1.4,
            }}
          >
            {pin.breweryCount} {pin.breweryCount === 1 ? 'brewery' : 'breweries'}
          </div>

          {/* Spotlight event */}
          {pin.spotlightEvent && (
            <div
              style={{
                color: 'rgba(249,247,242,0.65)',
                fontFamily: 'var(--font-be-vietnam-pro), sans-serif',
                fontSize: 'clamp(10px, 1vw, 12px)',
                lineHeight: 1.4,
                marginTop: 5,
                fontStyle: 'italic',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              Up next: {pin.spotlightEvent}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ─── Pin layer (inside ComposableMap for useMapContext) ───────────────────────

// Pins whose label renders to the left of the dot
const LABEL_LEFT = new Set([
  'boulder', 'loveland', 'longmont', 'golden',
  'grand-junction', 'summit-county', 'vail', 'aspen', 'steamboat-springs',
  'palisade',
])

function PinLayer({
  pins,
  loadingSlug,
  onProjectionReady,
}: {
  pins: RegionPin[]
  loadingSlug: string | null
  onProjectionReady: (data: ProjectionData) => void
}) {
  const { projection, width, height } = useMapContext()

  const projected = pins.flatMap((pin) => {
    const coords = projection([pin.lng, pin.lat])
    if (!coords) return []
    return [{ pin, x: coords[0], y: coords[1] }]
  })

  // Report projection data upward once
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
        const isLoading = pin.slug === loadingSlug
        const labelLeft = LABEL_LEFT.has(pin.slug)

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

        const shortName = pin.name.split(',')[0]
        const textAnchor = labelLeft ? 'end' : 'start'
        const textX = labelLeft ? x - 9 : x + 9

        return (
          <g key={pin.slug} style={{ pointerEvents: 'none' }}>
            <circle
              cx={x} cy={y} r={4}
              fill={Colors.primaryDark}
              stroke={Colors.accent}
              strokeWidth={1.5}
            />
            <text
              x={textX} y={y + 1}
              textAnchor={textAnchor}
              dominantBaseline="middle"
              style={{
                fill: 'rgba(249,247,242,0.82)',
                fontSize: '7.5px',
                fontFamily: 'var(--font-be-vietnam-pro), sans-serif',
                letterSpacing: '0.03em',
                pointerEvents: 'none',
                userSelect: 'none',
              }}
            >
              {shortName}
            </text>
          </g>
        )
      })}
    </g>
  )
}

// ─── Invisible hit-area overlay (HTML links, hover sync) ──────────────────────

function PinHitAreas({
  pins,
  projectionData,
  containerRef,
  hoveredSlug,
  loadingSlug,
  onHoverChange,
  onNavigate,
}: {
  pins: RegionPin[]
  projectionData: ProjectionData | null
  containerRef: React.RefObject<HTMLDivElement | null>
  hoveredSlug: string | null
  loadingSlug: string | null
  onHoverChange: (slug: string | null) => void
  onNavigate: (slug: string) => void
}) {
  const [containerRect, setContainerRect] = useState<DOMRect | null>(null)

  useEffect(() => {
    if (!containerRef.current) return
    const obs = new ResizeObserver(() => {
      setContainerRect(containerRef.current?.getBoundingClientRect() ?? null)
    })
    obs.observe(containerRef.current)
    setContainerRect(containerRef.current.getBoundingClientRect())
    return () => obs.disconnect()
  }, [containerRef])

  if (!projectionData || !containerRect) return null

  return (
    <>
      {projectionData.projected.map(({ slug, x, y }) => {
        const pin = pins.find(p => p.slug === slug)
        if (!pin) return null

        const screenX = containerRect.left + (x / projectionData.mapWidth) * containerRect.width
        const screenY = containerRect.top + (y / projectionData.mapHeight) * containerRect.height
        const HIT = 22

        const isHovered = slug === hoveredSlug
        const isLoading = slug === loadingSlug

        return (
          <Link
            key={slug}
            href={`/${slug}`}
            aria-label={`${pin.name} — ${pin.breweryCount} ${pin.breweryCount === 1 ? 'brewery' : 'breweries'}`}
            onClick={(e) => {
              e.preventDefault()
              if (!isLoading) onNavigate(slug)
            }}
            onMouseEnter={() => onHoverChange(slug)}
            onMouseLeave={() => onHoverChange(null)}
            onFocus={() => onHoverChange(slug)}
            onBlur={() => onHoverChange(null)}
            style={{
              position: 'fixed',
              left: screenX - HIT,
              top: screenY - HIT,
              width: HIT * 2,
              height: HIT * 2,
              borderRadius: '50%',
              cursor: isLoading ? 'wait' : 'pointer',
              // Visible ring on hover/focus for accessibility
              outline: isHovered ? `2px solid ${Colors.accent}` : 'none',
              outlineOffset: 4,
              zIndex: 10,
            }}
          />
        )
      })}
    </>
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
  const [projectionData, setProjectionData] = useState<ProjectionData | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const router = useRouter()

  const handleNavigate = useCallback((slug: string) => {
    setLoadingSlug(slug)
    router.push(`/${slug}`)
  }, [router])

  const hoveredPin = hoveredSlug ? (pins.find(p => p.slug === hoveredSlug) ?? null) : null

  return (
    <div
      ref={containerRef}
      style={{ position: 'relative', width: '100%', height: '100%' }}
    >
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

        {/* COLORADO label — lower-left, away from pins */}
        <text
          x="20%" y="77%"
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
          loadingSlug={loadingSlug}
          onProjectionReady={setProjectionData}
        />
      </ComposableMap>

      {/* HTML hit areas — outside SVG, position: fixed */}
      {projectionData && (
        <PinHitAreas
          pins={pins}
          projectionData={projectionData}
          containerRef={containerRef}
          hoveredSlug={hoveredSlug}
          loadingSlug={loadingSlug}
          onHoverChange={onHoverChange}
          onNavigate={handleNavigate}
        />
      )}

      {/* Portal tooltip */}
      <PinTooltip
        pin={hoveredPin}
        projectionData={projectionData}
        containerRef={containerRef}
      />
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
