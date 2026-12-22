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

const MIN_ZOOM = 0.6
const MAX_ZOOM = 4
const ZOOM_STEP = 0.06   // per wheel tick — was 0.12

function RegionUSMapInner({ pins }: { pins: RegionPin[] }) {
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null)
  const [loadingSlug, setLoadingSlug] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  // Pan offset as percentage of container dimensions
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const containerRef = useRef<HTMLDivElement>(null)
  const isPanning = useRef(false)
  const lastPointer = useRef({ x: 0, y: 0 })
  // For pinch-to-zoom tracking
  const lastPinchDist = useRef<number | null>(null)
  const router = useRouter()

  // Intercept wheel events to zoom the map, not the page
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const delta = e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP
      setZoom(z => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z + delta * z)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return
    isPanning.current = true
    lastPointer.current = { x: e.clientX, y: e.clientY }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }, [])

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isPanning.current) return
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    const dx = ((e.clientX - lastPointer.current.x) / rect.width) * 55   // dampened from 100
    const dy = ((e.clientY - lastPointer.current.y) / rect.height) * 55
    lastPointer.current = { x: e.clientX, y: e.clientY }
    setPan(p => ({ x: p.x + dx, y: p.y + dy }))
  }, [])

  const onPointerUp = useCallback(() => { isPanning.current = false }, [])

  // Touch pinch-to-zoom
  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (e.touches.length !== 2) { lastPinchDist.current = null; return }
    e.preventDefault()
    const [a, b] = [e.touches[0], e.touches[1]]
    const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)
    if (lastPinchDist.current !== null) {
      const ratio = dist / lastPinchDist.current
      // Dampen pinch: lerp toward ratio instead of applying it directly
      const dampened = 1 + (ratio - 1) * 0.5
      setZoom(z => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z * dampened)))
    }
    lastPinchDist.current = dist
  }, [])

  const onTouchEnd = useCallback(() => { lastPinchDist.current = null }, [])

  function handleNavigate(slug: string) {
    setLoadingSlug(slug)
    router.push(`/${slug}`)
  }

  const isZoomed = zoom < 0.95 || zoom > 1.05 || pan.x !== 0 || pan.y !== 0

  return (
    <div
      ref={containerRef}
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', cursor: isPanning.current ? 'grabbing' : 'grab' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      {/* Map content — scaled within container */}
      <div style={{
        width: '100%', height: '100%',
        transform: `scale(${zoom}) translate(${pan.x}%, ${pan.y}%)`,
        transformOrigin: 'center center',
        transition: isPanning.current ? 'none' : 'transform 0.08s ease-out',
        willChange: 'transform',
        pointerEvents: 'none',
      }}>
        <div style={{ width: '100%', height: '100%', pointerEvents: 'all' }}>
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
      </div>

      {/* Reset zoom button */}
      {isZoomed && (
        <button
          type="button"
          onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }) }}
          style={{
            position: 'absolute', bottom: 12, right: 12,
            padding: '4px 10px',
            fontSize: 11, fontFamily: 'var(--font-be-vietnam-pro)', fontWeight: 600,
            letterSpacing: '0.08em', textTransform: 'uppercase',
            color: Colors.primaryDark, backgroundColor: Colors.accent,
            border: 'none', borderRadius: 3, cursor: 'pointer', opacity: 0.9,
            pointerEvents: 'all',
          }}
          aria-label="Reset map zoom"
        >
          Reset
        </button>
      )}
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

  // Project all pins up front so both passes can use the coords
  const projected = pins.flatMap((pin) => {
    const coords = projection([pin.lng, pin.lat])
    if (!coords) return []
    return [{ pin, x: coords[0], y: coords[1] }]
  })

  return (
    <g>
      {/* Pass 1 — circles (painted first, so tooltips render on top) */}
      {projected.map(({ pin, x, y }) => {
        const isHovered = pin.slug === hoveredSlug
        const isLoading = pin.slug === loadingSlug

        if (isLoading) {
          return (
            <g key={pin.slug} style={{ pointerEvents: 'none' }}>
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
          )
        }

        return (
          <circle
            key={pin.slug}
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
        )
      })}

      {/* Pass 2 — tooltips (painted last, always on top of every circle) */}
      {projected.map(({ pin, x, y }) => {
        if (pin.slug !== hoveredSlug || pin.slug === loadingSlug) return null

        const lines = buildTooltipLines(pin)
        const estimatedWidths = lines.map(({ text, fontSize }) => text.length * fontSize * 0.62 + 28)
        const tooltipW = Math.max(140, ...estimatedWidths)
        const tooltipH = 18 + lines.length * 13
        const tooltipTop = y - tooltipH - 18

        return (
          <g key={`tooltip-${pin.slug}`} style={{ pointerEvents: 'none' }}>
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
