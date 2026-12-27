'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { RegionMapClient, type RegionPin } from '@/components/RegionMapClient'
import { AuthNavActions } from '@/components/AuthNavActions'
import { PoshCta } from '@/components/PoshPageShell'
import { Colors } from '@/lib/colors'

const APP_STORE_URL = 'https://apps.apple.com/us/app/hoppenings/id6749239343'
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.breweryevents.app'

const BENEFITS = [
  { title: "Tonight's Events", detail: "Live music, trivia, food trucks, and taproom happenings near you." },
  { title: "New Beer Releases", detail: "Know what's pouring before you walk in." },
  { title: "The Full Brewery Experience", detail: "Happy hours, deals, and everything on tap." },
]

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
                {pin.releaseCount > 0 && <StatRow label="New beers on tap" value={pin.releaseCount} accent />}
                {pin.happyHourCount > 0 && <StatRow label="Happy hours this week" value={pin.happyHourCount} accent />}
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
    <div style={{ backgroundColor: Colors.primaryDark }}>
      {/* ── Map section — full viewport height ── */}
      <div className="relative h-screen overflow-hidden">
        {/* Header */}
        <header className="absolute inset-x-0 top-0 z-20">
          <div className="flex h-16 items-center justify-between px-6 sm:px-10 lg:px-12">
            <Link href="/" style={{ textDecoration: 'none' }}>
              <span
                className="font-bold uppercase leading-none tracking-wide text-[clamp(1.4rem,3.5vw,2rem)]"
                style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
              >
                Hoppenings
              </span>
            </Link>
            <AuthNavActions />
          </div>
        </header>

        {/* Map */}
        <div className="absolute inset-[5%] overflow-hidden rounded-lg">
          <RegionMapClient
            pins={pins}
            hoveredSlug={hoveredSlug}
            onHoverChange={setHoveredSlug}
            className="h-full w-full"
          />
        </div>

        {/* Right-side hover info panel */}
        <HoverPanel pin={hoveredPin} />
      </div>

      {/* ── App CTA section ── */}
      <div className="relative overflow-hidden" style={{ backgroundColor: Colors.primaryDark }}>
        {/* Background radial gradients */}
        <div
          className="pointer-events-none absolute inset-0"
          aria-hidden
          style={{
            background: `
              radial-gradient(ellipse 80% 60% at 12% 10%, rgba(248,199,1,0.12) 0%, transparent 55%),
              radial-gradient(ellipse 70% 55% at 90% 90%, rgba(93,37,37,0.5) 0%, transparent 50%)
            `,
          }}
        />

        <div className="relative mx-auto max-w-5xl px-6 py-16 sm:px-10 sm:py-20 lg:px-12">
          <div className="grid gap-10 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,13rem)] sm:gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(12rem,15rem)]">
            {/* Text + benefits + buttons */}
            <div className="min-w-0">
              <p
                className="mb-3 text-[11px] font-semibold uppercase tracking-[0.28em] sm:text-xs"
                style={{ color: Colors.accent, fontFamily: 'var(--font-be-vietnam-pro)' }}
              >
                Get the app
              </p>
              <h2
                className="mb-4 text-2xl font-bold uppercase tracking-wide sm:text-3xl md:text-4xl"
                style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
              >
                Download Hoppenings
              </h2>
              <p
                className="mb-8 max-w-xl text-sm leading-relaxed sm:text-base"
                style={{ color: 'rgba(249,247,242,0.72)', fontFamily: 'var(--font-be-vietnam-pro)' }}
              >
                For taproom events, beer releases, and what&apos;s on tonight — powered by the same data you see here.
              </p>

              <ul className="mb-8 flex flex-col">
                {BENEFITS.map((item) => (
                  <li key={item.title} className="border-t py-4" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
                    <p
                      className="text-sm font-bold uppercase tracking-wide sm:text-base"
                      style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
                    >
                      {item.title}
                    </p>
                    <p
                      className="mt-1 text-xs sm:text-sm"
                      style={{ color: 'rgba(249,247,242,0.62)', fontFamily: 'var(--font-be-vietnam-pro)' }}
                    >
                      {item.detail}
                    </p>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center gap-3">
                <PoshCta href={APP_STORE_URL} external>
                  Download on the App Store
                </PoshCta>
                <PoshCta href={PLAY_STORE_URL} external>
                  Get it on Google Play
                </PoshCta>
              </div>
            </div>

            {/* Phone image */}
            <div className="mx-auto flex w-full max-w-[11rem] items-end justify-center sm:max-w-none sm:self-stretch">
              <Image
                src="/HoppeningsIphoneBent.png"
                alt="Hoppenings app on iPhone"
                width={1857}
                height={3096}
                className="h-auto w-full object-contain object-bottom"
                style={{ maxHeight: '480px' }}
                sizes="(max-width: 640px) 176px, 240px"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
