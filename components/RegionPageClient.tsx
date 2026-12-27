'use client'

import { useState } from 'react'
import Link from 'next/link'
import { RegionMapClient, type RegionPin } from '@/components/RegionMapClient'
import { AuthNavActions } from '@/components/AuthNavActions'
import { Colors } from '@/lib/colors'

const APP_STORE_URL = 'https://apps.apple.com/us/app/hoppenings/id6749239343'

// Group pins by state (CO first, then alpha)
function groupPins(pins: RegionPin[]): { label: string; pins: RegionPin[] }[] {
  const co: RegionPin[] = []
  const other: RegionPin[] = []
  for (const pin of pins) {
    if (pin.name.includes(', CO')) co.push(pin)
    else other.push(pin)
  }
  const groups: { label: string; pins: RegionPin[] }[] = []
  if (co.length > 0) groups.push({ label: 'Colorado', pins: co })
  // Group remaining by state suffix
  const byState = new Map<string, RegionPin[]>()
  for (const pin of other) {
    const match = pin.name.match(/, ([A-Z]{2})$/)
    const stateKey = match ? match[1] : 'Other'
    const arr = byState.get(stateKey) ?? []
    arr.push(pin)
    byState.set(stateKey, arr)
  }
  for (const [state, statePins] of [...byState.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    groups.push({ label: state, pins: statePins })
  }
  return groups
}

export function RegionPageClient({ pins }: { pins: RegionPin[] }) {
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null)
  const groups = groupPins(pins)

  return (
    <div
      className="relative min-h-screen overflow-hidden"
      style={{ backgroundColor: Colors.primaryDark }}
    >
      {/* Map — slightly inset so it doesn't bleed to every edge */}
      <div className="absolute inset-[5%] overflow-hidden rounded-lg">
        <RegionMapClient
          pins={pins}
          hoveredSlug={hoveredSlug}
          onHoverChange={setHoveredSlug}
          className="h-full w-full"
        />
      </div>

      {/* Header — title on the left, auth + app button on the right */}
      <header className="absolute inset-x-0 top-0 z-20">
        <div className="flex h-16 items-center justify-between px-6 sm:px-10 lg:px-12">
          <Link
            href="/"
            className="flex items-baseline gap-3 no-underline"
            style={{ textDecoration: 'none' }}
          >
            <h1
              className="font-bold uppercase leading-none tracking-wide text-[clamp(1.5rem,4vw,2.5rem)]"
              style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
            >
              Hoppenings
            </h1>
          </Link>
          <div className="flex items-center gap-3">
            <a
              href={APP_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:flex items-center gap-2 rounded-md px-4 py-1.5 text-sm font-semibold uppercase tracking-widest"
              style={{
                backgroundColor: Colors.accent,
                color: Colors.primaryDark,
                fontFamily: 'var(--font-fjalla-one)',
                textDecoration: 'none',
                whiteSpace: 'nowrap',
              }}
            >
              Get the App
            </a>
            <AuthNavActions />
          </div>
        </div>
      </header>

      {/* City list overlay — desktop only, left side of map */}
      <div
        className="absolute hidden lg:flex flex-col z-10"
        style={{
          top: '10%',
          bottom: '8%',
          left: 'calc(5% + 12px)',
          width: 180,
        }}
      >
        <div
          className="flex-1 overflow-y-auto rounded-lg"
          style={{
            backgroundColor: 'rgba(28, 8, 0, 0.88)',
            border: '1px solid rgba(248,199,1,0.2)',
            boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          }}
        >
          {/* Gold top bar */}
          <div style={{ height: 3, backgroundColor: Colors.accent, borderRadius: '8px 8px 0 0' }} />

          <div style={{ padding: '10px 0 10px' }}>
            {groups.map(({ label, pins: groupPins }) => (
              <div key={label}>
                {/* State header */}
                <div
                  style={{
                    color: 'rgba(249,247,242,0.35)',
                    fontFamily: 'var(--font-fjalla-one), sans-serif',
                    fontSize: 10,
                    letterSpacing: '0.15em',
                    padding: '8px 14px 4px',
                    textTransform: 'uppercase',
                  }}
                >
                  {label}
                </div>
                {groupPins.map((pin) => {
                  const isHovered = pin.slug === hoveredSlug
                  const shortName = pin.name.split(',')[0]
                  return (
                    <Link
                      key={pin.slug}
                      href={`/${pin.slug}`}
                      onMouseEnter={() => setHoveredSlug(pin.slug)}
                      onMouseLeave={() => setHoveredSlug(null)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        padding: '5px 14px',
                        textDecoration: 'none',
                        backgroundColor: isHovered ? 'rgba(248,199,1,0.1)' : 'transparent',
                        transition: 'background-color 0.12s ease',
                      }}
                    >
                      {/* Dot indicator */}
                      <span
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: '50%',
                          flexShrink: 0,
                          backgroundColor: isHovered ? Colors.accent : 'rgba(248,199,1,0.4)',
                          transition: 'background-color 0.12s ease',
                        }}
                      />
                      <span
                        style={{
                          color: isHovered ? 'rgba(249,247,242,0.95)' : 'rgba(249,247,242,0.65)',
                          fontFamily: 'var(--font-be-vietnam-pro), sans-serif',
                          fontSize: 12,
                          lineHeight: 1.3,
                          transition: 'color 0.12s ease',
                        }}
                      >
                        {shortName}
                      </span>
                      {pin.breweryCount > 0 && (
                        <span
                          style={{
                            color: 'rgba(249,247,242,0.3)',
                            fontFamily: 'var(--font-be-vietnam-pro), sans-serif',
                            fontSize: 10,
                            marginLeft: 'auto',
                          }}
                        >
                          {pin.breweryCount}
                        </span>
                      )}
                    </Link>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Subtitle overlay — bottom-left, desktop shifts right of city list */}
      <div className="absolute bottom-10 z-10" style={{ left: 'calc(5% + 12px)', right: '5%' }}>
        <p
          className="max-w-xs text-sm leading-relaxed sm:text-base lg:hidden"
          style={{ color: 'rgba(249,247,242,0.72)', fontFamily: 'var(--font-be-vietnam-pro)' }}
        >
          Select your region to see breweries, events, and beer releases. Updated Daily.
        </p>
      </div>
    </div>
  )
}
