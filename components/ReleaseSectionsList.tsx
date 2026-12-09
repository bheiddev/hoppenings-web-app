import Image from 'next/image'
import Link from 'next/link'
import { BeerReleaseCard } from '@/components/BeerReleaseCard'
import { CardCarousel } from '@/components/CardCarousel'
import { ExploreTeaserRow } from '@/components/ExploreTeaserRow'
import { Colors } from '@/lib/colors'
import { formatReleaseDate } from '@/lib/utils'
import { splitReleasesForDisplay, type ReleaseListSection } from '@/lib/releaseSections'
import type { BeerRelease } from '@/types/supabase'

function SectionHeading({
  title,
  variant,
}: {
  title: string
  variant: 'posh' | 'light'
}) {
  return (
    <h2
      className="mb-2 text-2xl font-bold uppercase tracking-wide sm:text-3xl"
      style={{
        color: variant === 'posh' ? Colors.accent : Colors.primary,
        fontFamily: 'var(--font-fjalla-one)',
      }}
    >
      {title}
    </h2>
  )
}

function PoshReleaseRow({
  release,
  href,
  showBrewery,
}: {
  release: BeerRelease
  href: string
  showBrewery: boolean
}) {
  const meta = [release.Type, formatReleaseDate(release.release_date)].filter(Boolean).join(' · ')

  return (
    <li>
      <ExploreTeaserRow
        item={{
          id: release.id,
          title: release.beer_name,
          subtitle: showBrewery ? release.breweries?.name : undefined,
          meta: meta || undefined,
          description: release.description?.trim() || undefined,
          href,
          imageUrl: release.breweries?.image_url ?? null,
        }}
      />
    </li>
  )
}

function LightReleaseRow({
  release,
  href,
}: {
  release: BeerRelease
  href: string
}) {
  const imageUrl = release.breweries?.image_url
  return (
    <li>
      <Link
        href={href}
        className="flex items-start gap-4 border-t py-4 transition-opacity hover:opacity-85"
        style={{ borderColor: Colors.border }}
      >
        {imageUrl ? (
          <span className="relative mt-0.5 h-20 w-32 shrink-0 overflow-hidden sm:h-24 sm:w-40">
            <Image src={imageUrl} alt="" fill className="object-cover" sizes="160px" />
          </span>
        ) : (
          <span
            className="mt-0.5 h-20 w-32 shrink-0 sm:h-24 sm:w-40"
            style={{ backgroundColor: Colors.surfaceLight }}
            aria-hidden
          />
        )}
        <span className="min-w-0 flex-1">
          <span
            className="block text-lg font-bold uppercase tracking-wide sm:text-xl"
            style={{ color: Colors.textPrimary, fontFamily: 'var(--font-fjalla-one)' }}
          >
            {release.beer_name}
          </span>
          {release.description ? (
            <span
              className="mt-1.5 block text-sm leading-snug line-clamp-2"
              style={{
                color: Colors.textSecondary,
                fontFamily: 'var(--font-be-vietnam-pro)',
              }}
            >
              {release.description}
            </span>
          ) : null}
          <span
            className="mt-1.5 block text-xs uppercase tracking-[0.14em]"
            style={{ color: Colors.primary, fontFamily: 'var(--font-be-vietnam-pro)' }}
          >
            {[release.Type, formatReleaseDate(release.release_date)].filter(Boolean).join(' · ')}
          </span>
        </span>
      </Link>
    </li>
  )
}

function releaseHref(
  release: BeerRelease,
  getHref?: (release: BeerRelease) => string
): string {
  if (getHref) return getHref(release)
  // Fallback when caller did not attach slugs — detail pages prefer generateReleaseSlug upstream.
  return `/releases/${release.id}`
}

export function ReleaseSectionsList({
  releases,
  variant = 'posh',
  showBrewery = true,
  getHref,
  /** When true, Just Dropped has no section header (mobile parity). */
  hideJustDroppedHeading = true,
  mode = 'rows',
}: {
  releases: BeerRelease[]
  variant?: 'posh' | 'light'
  showBrewery?: boolean
  getHref?: (release: BeerRelease) => string
  hideJustDroppedHeading?: boolean
  mode?: 'rows' | 'cards'
}) {
  const sections = splitReleasesForDisplay(releases)
  if (sections.length === 0) return null

  return (
    <div className="space-y-10">
      {sections.map((section) => (
        <ReleaseSectionBlock
          key={section.id}
          section={section}
          variant={variant}
          showBrewery={showBrewery}
          getHref={getHref}
          hideJustDroppedHeading={hideJustDroppedHeading}
          mode={mode}
        />
      ))}
    </div>
  )
}

function ReleaseSectionBlock({
  section,
  variant,
  showBrewery,
  getHref,
  hideJustDroppedHeading,
  mode,
}: {
  section: ReleaseListSection
  variant: 'posh' | 'light'
  showBrewery: boolean
  getHref?: (release: BeerRelease) => string
  hideJustDroppedHeading: boolean
  mode: 'rows' | 'cards'
}) {
  const showHeading =
    section.title != null &&
    !(hideJustDroppedHeading && section.id === 'just-dropped')

  return (
    <section>
      {showHeading && section.title ? (
        <SectionHeading title={section.title} variant={variant} />
      ) : null}

      {mode === 'cards' ? (
        <CardCarousel>
          {section.releases.map((release) => (
            <BeerReleaseCard key={release.id} beerRelease={release} />
          ))}
        </CardCarousel>
      ) : (
        <ul className="flex flex-col">
          {section.releases.map((release) =>
            variant === 'posh' ? (
              <PoshReleaseRow
                key={release.id}
                release={release}
                href={releaseHref(release, getHref)}
                showBrewery={showBrewery}
              />
            ) : (
              <LightReleaseRow
                key={release.id}
                release={release}
                href={releaseHref(release, getHref)}
              />
            )
          )}
        </ul>
      )}
    </section>
  )
}
