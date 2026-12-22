import type { Metadata } from 'next'
import { RegionMapClient } from '@/components/RegionMapClient'
import { AuthNavActions } from '@/components/AuthNavActions'
import { Colors } from '@/lib/colors'
import {
  CITY_CONFIG,
  displayNameForRegionSlug,
  listPublicRegionBuckets,
} from '@/lib/seoCities'

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://hoppeningsco.com'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Hoppenings | Colorado Brewery Guide by Region',
  description:
    'Pick your Front Range region for a daily-updated brewery guide — events, beer releases, and happy hours crawled from local taprooms.',
  alternates: { canonical: BASE_URL },
  openGraph: {
    title: 'Hoppenings | Colorado Brewery Guide by Region',
    description:
      'Region-by-region Colorado brewery guides, updated daily from local brewery posts.',
    url: BASE_URL,
    type: 'website',
  },
}

export default async function Home() {
  const regionBuckets = await listPublicRegionBuckets()

  const regionPins = regionBuckets.flatMap((bucket) => {
    const cfg = CITY_CONFIG[bucket.slug]
    if (!cfg?.lat || !cfg?.lng) return []
    return [{
      slug: bucket.slug,
      name: displayNameForRegionSlug(bucket.slug, bucket.displayLabel),
      lat: cfg.lat,
      lng: cfg.lng,
    }]
  })

  const siteJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Hoppenings',
    url: BASE_URL,
    potentialAction: {
      '@type': 'SearchAction',
      target: `${BASE_URL}/events`,
      'query-input': 'required name=search_term_string',
    },
  }

  return (
    <div
      className="relative min-h-screen overflow-hidden"
      style={{ backgroundColor: Colors.primaryDark }}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(siteJsonLd) }}
      />

      {/* Full-screen map */}
      <div className="absolute inset-0">
        <RegionMapClient pins={regionPins} className="h-full w-full" />
      </div>

      {/* Gradient overlay — darkens edges so text reads cleanly */}
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden
        style={{
          background: `
            linear-gradient(to bottom, rgba(58,21,21,0.82) 0%, rgba(58,21,21,0.08) 25%, rgba(58,21,21,0.08) 72%, rgba(58,21,21,0.82) 100%),
            linear-gradient(to right, rgba(58,21,21,0.65) 0%, transparent 40%),
            radial-gradient(ellipse 90% 70% at 15% 20%, rgba(248,199,1,0.07) 0%, transparent 55%)
          `,
        }}
      />

      {/* Auth header */}
      <header className="absolute inset-x-0 top-0 z-20">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-end px-6 sm:px-10 lg:px-12">
          <AuthNavActions />
        </div>
      </header>

      {/* Title overlay — bottom-left */}
      <div className="absolute bottom-10 left-6 z-10 sm:left-10 lg:left-12">
        <p
          className="mb-3 text-[11px] font-semibold uppercase tracking-[0.35em]"
          style={{ color: Colors.accent, fontFamily: 'var(--font-be-vietnam-pro)' }}
        >
          Colorado craft
        </p>
        <h1
          className="mb-3 font-bold uppercase leading-[0.9] tracking-wide text-[clamp(2.5rem,7vw,5rem)]"
          style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          Hoppenings
        </h1>
        <p
          className="max-w-xs text-sm leading-relaxed sm:text-base"
          style={{ color: 'rgba(249,247,242,0.72)', fontFamily: 'var(--font-be-vietnam-pro)' }}
        >
          Hover a pin to explore tonight&apos;s taprooms, events, and releases.
        </p>
      </div>
    </div>
  )
}
