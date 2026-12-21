import type { Metadata } from 'next'
import { PoshLanding } from '@/components/PoshLanding'
import { LiveClock } from '@/components/LiveClock'
import { RegionMapClient } from '@/components/RegionMapClient'
import {
  CITY_CONFIG,
  displayNameForRegionSlug,
  listPublicRegionBuckets,
  REGION_LINK_ORDER,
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
  const regionLinks = regionBuckets
    .map((bucket) => ({
      label: displayNameForRegionSlug(bucket.slug, bucket.displayLabel),
      href: `/${bucket.slug}`,
      slug: bucket.slug,
    }))
    .sort((a, b) => {
      const ai = REGION_LINK_ORDER.indexOf(a.slug)
      const bi = REGION_LINK_ORDER.indexOf(b.slug)
      if (ai === -1 && bi === -1) return a.label.localeCompare(b.label)
      if (ai === -1) return 1
      if (bi === -1) return -1
      return ai - bi
    })
    .map(({ label, href }) => ({ label, href }))

  // Build map pins — only for active regions that have lat/lng coordinates
  const regionPins = regionBuckets
    .flatMap((bucket) => {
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
    <PoshLanding
      eyebrow="Colorado craft"
      title={
        <span className="font-bold uppercase leading-[0.9] tracking-wide text-[clamp(3.25rem,14vw,8.5rem)]">
          Hoppenings
        </span>
      }
      subtitle="Select a region to explore tonight's taprooms, events, and releases."
      aboveLinks={<LiveClock />}
      links={regionLinks}
      linksAriaLabel="Choose a region"
      rightVisual={<RegionMapClient pins={regionPins} className="h-full w-full" />}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(siteJsonLd) }}
      />
    </PoshLanding>
  )
}
