import type { Metadata } from 'next'
import { RegionPageClient } from '@/components/RegionPageClient'
import { supabase } from '@/lib/supabase'
import { getAllBreweriesWithSlugs } from '@/lib/breweries'
import {
  CITY_CONFIG,
  displayNameForRegionSlug,
  listPublicRegionBuckets,
  regionSlugFromRegionField,
} from '@/lib/seoCities'

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://hoppeningsco.com'

export const revalidate = 1800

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
  const nextWeek = new Date()
  nextWeek.setDate(nextWeek.getDate() + 7)
  const nextWeekStr = nextWeek.toISOString().slice(0, 10)

  const [regionBuckets, allBreweries, upcomingEventRows, happyHourRows, todayReleaseRows] = await Promise.all([
    listPublicRegionBuckets().catch(() => []),
    getAllBreweriesWithSlugs({ refreshImages: false }).catch(() => []),
    // Events for the next 7 days — featured first, then soonest — for counts + spotlight
    supabase
      .from('events_base')
      .select('brewery_id, title, featured')
      .gte('event_date', today)
      .lte('event_date', nextWeekStr)
      .order('featured', { ascending: false })
      .order('event_date', { ascending: true })
      .then(({ data }) => data ?? [])
      .catch(() => []),
    supabase
      .from('happy_hour_deals')
      .select('brewery_id')
      .eq('deal_date', today)
      .then(({ data }) => data ?? [])
      .catch(() => []),
    supabase
      .from('beer_releases_base')
      .select('brewery_id')
      .eq('release_date', today)
      .then(({ data }) => data ?? [])
      .catch(() => []),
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

  // Upcoming event counts + spotlight (featured first, then soonest)
  const eventCountBySlug = new Map<string, number>()
  const spotlightBySlug = new Map<string, string>()
  for (const row of upcomingEventRows) {
    const slug = breweryIdToSlug.get(row.brewery_id)
    if (!slug) continue
    eventCountBySlug.set(slug, (eventCountBySlug.get(slug) ?? 0) + 1)
    if (!spotlightBySlug.has(slug)) spotlightBySlug.set(slug, row.title)
  }

  // Today's happy hour counts
  const happyHourCountBySlug = new Map<string, number>()
  for (const row of happyHourRows) {
    const slug = breweryIdToSlug.get(row.brewery_id)
    if (!slug) continue
    happyHourCountBySlug.set(slug, (happyHourCountBySlug.get(slug) ?? 0) + 1)
  }

  // Today's release counts
  const releaseCountBySlug = new Map<string, number>()
  for (const row of todayReleaseRows) {
    const slug = breweryIdToSlug.get(row.brewery_id)
    if (!slug) continue
    releaseCountBySlug.set(slug, (releaseCountBySlug.get(slug) ?? 0) + 1)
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
      spotlightEvent: spotlightBySlug.get(bucket.slug) ?? null,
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
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(siteJsonLd) }}
      />
      <RegionPageClient pins={regionPins} />
    </>
  )
}
