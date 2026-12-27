import type { MetadataRoute } from 'next'
import { getAllReleasesWithSlugs } from '@/lib/releases'
import { getAllEventsWithSlugs } from '@/lib/events'
import { getAllBreweriesWithSlugs } from '@/lib/breweries'
import { selectEventsForSitemap } from '@/lib/contentExpiry'
import { ACTIVITY_CONFIG, listPublicRegionBuckets } from '@/lib/seoCities'

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://hoppeningsco.com'

export const revalidate = 3600

/**
 * Sitemap only lists indexable URLs (see lib/contentExpiry.ts):
 * city/brewery hubs, releases in window, and a small event set
 * (next occurrence per recurring series + rich near-term one-offs).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [releases, events, breweries] = await Promise.all([
    getAllReleasesWithSlugs().catch(() => []),
    getAllEventsWithSlugs().catch(() => []),
    getAllBreweriesWithSlugs().catch(() => []),
  ])
  const sitemapEvents = selectEventsForSitemap(events)

  const now = new Date()

  // Region hubs are the primary SEO surfaces (daily curated local content).
  // Global /events|/releases|/breweries are secondary indexes.
  const staticPages: MetadataRoute.Sitemap = [
    { url: BASE_URL, lastModified: now, changeFrequency: 'daily', priority: 1 },
    { url: `${BASE_URL}/events`, lastModified: now, changeFrequency: 'daily', priority: 0.7 },
    { url: `${BASE_URL}/releases`, lastModified: now, changeFrequency: 'daily', priority: 0.7 },
    { url: `${BASE_URL}/breweries`, lastModified: now, changeFrequency: 'weekly', priority: 0.7 },
  ]

  const regionSlugs = (await listPublicRegionBuckets().catch(() => [])).map((bucket) => bucket.slug)

  const cityPages: MetadataRoute.Sitemap = regionSlugs.map((city) => ({
    url: `${BASE_URL}/${city}`,
    lastModified: now,
    changeFrequency: 'hourly' as const,
    priority: 0.95,
  }))

  const cityCategoryPages: MetadataRoute.Sitemap = regionSlugs.flatMap((city) => ([
    {
      url: `${BASE_URL}/${city}/events`,
      lastModified: now,
      changeFrequency: 'hourly' as const,
      priority: 0.9,
    },
    {
      url: `${BASE_URL}/${city}/breweries`,
      lastModified: now,
      changeFrequency: 'daily' as const,
      priority: 0.88,
    },
    {
      url: `${BASE_URL}/${city}/releases`,
      lastModified: now,
      changeFrequency: 'daily' as const,
      priority: 0.88,
    },
    {
      url: `${BASE_URL}/${city}/happy-hours`,
      lastModified: now,
      changeFrequency: 'daily' as const,
      priority: 0.85,
    },
  ]))

  const cityActivityPages: MetadataRoute.Sitemap = regionSlugs.flatMap((city) =>
    Object.keys(ACTIVITY_CONFIG).map((activity) => ({
      url: `${BASE_URL}/${city}/${activity}`,
      lastModified: now,
      changeFrequency: 'daily' as const,
      priority: 0.8,
    }))
  )

  const releasePages: MetadataRoute.Sitemap = releases.map((r) => ({
    url: `${BASE_URL}/releases/${r.slug}`,
    lastModified: new Date(r.created_at),
    changeFrequency: 'weekly' as const,
    priority: 0.55,
  }))

  const eventPages: MetadataRoute.Sitemap = sitemapEvents.map((e) => ({
    url: `${BASE_URL}/events/${e.slug}`,
    lastModified: new Date(e.created_at),
    changeFrequency: 'weekly' as const,
    priority: 0.55,
  }))

  const breweryPages: MetadataRoute.Sitemap = breweries.map((b) => ({
    url: `${BASE_URL}/breweries/${b.slug}`,
    lastModified: new Date(b.created_at),
    changeFrequency: 'weekly' as const,
    priority: 0.75,
  }))

  // Region hubs first so crawlers see them before the long tail of detail URLs.
  return [
    ...staticPages,
    ...cityPages,
    ...cityCategoryPages,
    ...cityActivityPages,
    ...breweryPages,
    ...releasePages,
    ...eventPages,
  ]
}
