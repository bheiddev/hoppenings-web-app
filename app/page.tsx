import type { Metadata } from 'next'
import { RegionMapClient } from '@/components/RegionMapClient'
import { AuthNavActions } from '@/components/AuthNavActions'
import { Colors } from '@/lib/colors'
import { supabase } from '@/lib/supabase'
import { getAllBreweriesWithSlugs } from '@/lib/breweries'
import {
  CITY_CONFIG,
  displayNameForRegionSlug,
  listPublicRegionBuckets,
  regionSlugFromRegionField,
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
  const today = new Date().toISOString().slice(0, 10)
  const in30Days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

  // Fetch everything in parallel
  const [regionBuckets, allBreweries, upcomingEventRows, happyHourRows, upcomingReleaseRows] = await Promise.all([
    listPublicRegionBuckets(),
    getAllBreweriesWithSlugs({ refreshImages: false }),
    // Upcoming events in next 30 days (richer than today-only)
    supabase
      .from('events_base')
      .select('brewery_id')
      .gte('event_date', today)
      .lte('event_date', in30Days)
      .then(({ data }) => data ?? []),
    supabase
      .from('happy_hour_deals')
      .select('brewery_id')
      .eq('deal_date', today)
      .then(({ data }) => data ?? []),
    supabase
      .from('beer_releases_base')
      .select('beer_name, brewery_id, breweries!beer_releases_brewery_id_fkey ( name )')
      .gte('release_date', today)
      .lte('release_date', in30Days)
      .then(({ data }) => (data ?? []) as unknown as Array<{ beer_name: string; brewery_id: string; breweries: Array<{ name: string }> }>),
  ])

  // Build brewery_id → region slug lookup
  const breweryIdToSlug = new Map<string, string>()
  const breweryCountBySlug = new Map<string, number>()
  for (const brewery of allBreweries) {
    const slug = regionSlugFromRegionField(brewery.Region)
    if (!slug) continue
    breweryIdToSlug.set(brewery.id, slug)
    breweryCountBySlug.set(slug, (breweryCountBySlug.get(slug) ?? 0) + 1)
  }

  // Upcoming event counts (next 30 days)
  const eventCountBySlug = new Map<string, number>()
  for (const row of upcomingEventRows) {
    const slug = breweryIdToSlug.get(row.brewery_id)
    if (!slug) continue
    eventCountBySlug.set(slug, (eventCountBySlug.get(slug) ?? 0) + 1)
  }

  // Happy hour counts for today
  const happyHourCountBySlug = new Map<string, number>()
  for (const row of happyHourRows) {
    const slug = breweryIdToSlug.get(row.brewery_id)
    if (!slug) continue
    happyHourCountBySlug.set(slug, (happyHourCountBySlug.get(slug) ?? 0) + 1)
  }

  // Upcoming release counts + first release highlight
  const releaseCountBySlug = new Map<string, number>()
  const topReleaseBySlug = new Map<string, { beerName: string; breweryName: string }>()
  for (const row of upcomingReleaseRows) {
    const slug = breweryIdToSlug.get(row.brewery_id)
    if (!slug) continue
    releaseCountBySlug.set(slug, (releaseCountBySlug.get(slug) ?? 0) + 1)
    if (!topReleaseBySlug.has(slug)) {
      const breweryName = Array.isArray(row.breweries) ? (row.breweries[0]?.name ?? null) : null
      if (row.beer_name && breweryName) {
        topReleaseBySlug.set(slug, { beerName: row.beer_name, breweryName })
      }
    }
  }

  const regionPins = regionBuckets.flatMap((bucket) => {
    const cfg = CITY_CONFIG[bucket.slug]
    if (!cfg?.lat || !cfg?.lng) return []
    return [{
      slug: bucket.slug,
      name: displayNameForRegionSlug(bucket.slug, bucket.displayLabel),
      lat: cfg.lat,
      lng: cfg.lng,
      timezone: cfg.timezone ?? 'America/Denver',
      breweryCount: breweryCountBySlug.get(bucket.slug) ?? 0,
      eventCount: eventCountBySlug.get(bucket.slug) ?? 0,
      happyHourCount: happyHourCountBySlug.get(bucket.slug) ?? 0,
      releaseCount: releaseCountBySlug.get(bucket.slug) ?? 0,
      topRelease: topReleaseBySlug.get(bucket.slug),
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

      {/* Map — slightly inset so it doesn't bleed to every edge */}
      <div
        className="absolute inset-[5%] overflow-hidden rounded-lg"
        style={{ backgroundColor: Colors.background }}
      >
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

      {/* Header — title on the left, auth on the right */}
      <header className="absolute inset-x-0 top-0 z-20">
        <div className="flex h-16 items-center justify-between px-6 sm:px-10 lg:px-12">
          <div className="flex items-baseline gap-3">
            <h1
              className="font-bold uppercase leading-none tracking-wide text-[clamp(1.5rem,4vw,2.5rem)]"
              style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
            >
              Hoppenings
            </h1>
          </div>
          <AuthNavActions />
        </div>
      </header>

      {/* Subtitle overlay — bottom-left */}
      <div className="absolute bottom-10 left-6 z-10 sm:left-10 lg:px-12">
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
