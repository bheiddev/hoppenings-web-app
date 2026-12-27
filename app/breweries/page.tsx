import { Metadata } from 'next'
import Link from 'next/link'
import { BreweryCard } from '@/components/BreweryCard'
import { CardCarousel } from '@/components/CardCarousel'
import { Colors } from '@/lib/colors'
import { getAllBreweriesWithSlugs } from '@/lib/breweries'
import { getBreweryCardContext, getBreweryCardContextMap } from '@/lib/breweryCardContext'
import {
  displayNameForRegionSlug,
  filterBreweriesForCity,
  listPublicRegionBuckets,
  sortRegionBucketsForDisplay,
} from '@/lib/seoCities'

export const metadata: Metadata = {
  title: 'Breweries in Colorado Springs, Fort Collins, Boulder & Longmont | Hoppenings',
  description: 'Explore Colorado breweries by city, with brewery details, events, and recent beer releases in Colorado Springs, Fort Collins, Boulder, and Longmont.',
  keywords: 'breweries in colorado springs, fort collins breweries, boulder breweries, longmont breweries, colorado brewery directory',
  openGraph: {
    title: 'Breweries | Hoppenings',
    description: 'Explore local breweries, craft beer makers, and brewery information.',
    type: 'website',
  },
}

export default async function BreweriesPage() {
  const [breweries, breweryCardContext] = await Promise.all([
    getAllBreweriesWithSlugs().catch(() => []),
    getBreweryCardContextMap().catch(() => new Map()),
  ])
  const regionBuckets = sortRegionBucketsForDisplay(await listPublicRegionBuckets().catch(() => []))
  const cityEntries = regionBuckets
    .map((bucket) => ({
      citySlug: bucket.slug,
      cityName: displayNameForRegionSlug(bucket.slug, bucket.displayLabel),
      breweries: filterBreweriesForCity(breweries, bucket.slug),
    }))
    .filter(({ breweries }) => breweries.length > 0)

  return (
    <div className="min-h-screen" style={{ backgroundColor: Colors.surfaceMedium }}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <h1 className="text-3xl font-bold mb-8" style={{ color: Colors.primary, fontFamily: 'var(--font-fjalla-one)' }}>
          BREWERIES
        </h1>
        <div className="flex flex-wrap gap-3 mb-10">
          {cityEntries.map(({ citySlug, cityName }) => (
            <Link
              key={citySlug}
              href={`/${citySlug}/breweries`}
              className="px-4 py-2 rounded-full text-sm font-semibold"
              style={{ backgroundColor: Colors.primary, color: Colors.onPrimary }}
            >
              {cityName}
            </Link>
          ))}
        </div>
        
        {breweries.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-lg" style={{ color: Colors.textPrimary, fontFamily: 'var(--font-be-vietnam-pro)' }}>
              No breweries found. Check back soon!
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {cityEntries.map(({ citySlug, cityName, breweries: cityBreweries }) => (
              <section key={citySlug} className="space-y-4">
                <div className="flex items-center justify-between pb-2 border-b-2" style={{ borderColor: Colors.dividerLight }}>
                  <h2 className="text-2xl font-bold" style={{ color: Colors.primary, fontFamily: 'var(--font-fjalla-one)' }}>
                    {cityName}
                  </h2>
                  <Link href={`/${citySlug}/breweries`} className="underline text-sm" style={{ color: Colors.primary }}>
                    View all
                  </Link>
                </div>
                <CardCarousel>
                  {cityBreweries.map((brewery) => (
                    <BreweryCard
                      key={brewery.id}
                      brewery={brewery}
                      context={getBreweryCardContext(breweryCardContext, brewery.id)}
                    />
                  ))}
                </CardCarousel>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

