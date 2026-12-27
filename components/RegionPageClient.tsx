'use client'

import { useState } from 'react'
import Link from 'next/link'
import { RegionMapClient, type RegionPin } from '@/components/RegionMapClient'
import { AuthNavActions } from '@/components/AuthNavActions'
import { Colors } from '@/lib/colors'

const APP_STORE_URL = 'https://apps.apple.com/us/app/hoppenings/id6749239343'

function HoverPanel({ pin }: { pin: RegionPin | null }) {
  return (
    <div
      className="absolute hidden lg:block z-10"
      style={{
        top: '10%',
        right: 'calc(5% + 12px)',
        width: 220,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          backgroundColor: 'rgba(28, 8, 0, 0.92)',
          borderRadius: 10,
          border: '1px solid rgba(248,199,1,0.2)',
          boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          overflow: 'hidden',
          opacity: pin ? 1 : 0,
          transition: 'opacity 0.18s ease',
        }}
      >
        <div style={{ height: 3, backgroundColor: Colors.accent }} />
        <div style={{ padding: '14px 18px 16px' }}>
          {pin && (
            <>
              <div
                style={{
                  color: 'rgba(249,247,242,0.95)',
                  fontFamily: 'var(--font-fjalla-one), sans-serif',
                  fontSize: 16,
                  letterSpacing: '0.07em',
                  lineHeight: 1.2,
                  marginBottom: 10,
                }}
              >
                {pin.name.toUpperCase()}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <StatRow label="Breweries" value={pin.breweryCount} />
                {pin.eventCount > 0 && <StatRow label="Events this week" value={pin.eventCount} accent />}
                {pin.releaseCount > 0 && <StatRow label="Releases today" value={pin.releaseCount} accent />}
                {pin.happyHourCount > 0 && <StatRow label="Happy hours today" value={pin.happyHourCount} accent />}
              </div>

              {pin.spotlightEvent && (
                <div
                  style={{
                    marginTop: 10,
                    paddingTop: 10,
                    borderTop: '1px solid rgba(248,199,1,0.15)',
                    color: 'rgba(249,247,242,0.6)',
                    fontFamily: 'var(--font-be-vietnam-pro), sans-serif',
                    fontSize: 11,
                    fontStyle: 'italic',
                    lineHeight: 1.4,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Up next: {pin.spotlightEvent}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function StatRow({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <span
        style={{
          color: 'rgba(249,247,242,0.5)',
          fontFamily: 'var(--font-be-vietnam-pro), sans-serif',
          fontSize: 11,
        }}
      >
        {label}
      </span>
      <span
        style={{
          color: accent ? Colors.accent : 'rgba(249,247,242,0.85)',
          fontFamily: 'var(--font-fjalla-one), sans-serif',
          fontSize: 14,
        }}
      >
        {value}
      </span>
    </div>
  )
}

export function RegionPageClient({ pins }: { pins: RegionPin[] }) {
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null)
  const hoveredPin = hoveredSlug ? (pins.find(p => p.slug === hoveredSlug) ?? null) : null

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

      {/* Right-side hover info panel */}
      <HoverPanel pin={hoveredPin} />
    </div>
  )
}
