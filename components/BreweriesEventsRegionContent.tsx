import React from 'react'
import { Colors } from '@/lib/colors'
import { BreweryWithData, breweryAnchorId } from '@/lib/breweriesEventsRegions'
import { formatInstagramHref, formatInstagramLabel } from '@/lib/breweryUtils'
import { adminVisibleEvents, shouldShowEventInAdmin } from '@/lib/utils'
import { AddBreweryControl } from '@/components/AddBreweryControl'
import { BreweryAdminDetails } from '@/components/BreweryAdminDetails'
import { EventsTableWithDelete } from '@/components/EventsTableWithDelete'
import { ProposedEventsTable } from '@/components/ProposedEventsTable'
import { ProposedBeerReleasesTable } from '@/components/ProposedBeerReleasesTable'
import { BeerReleasesTableWithActions } from '@/components/BeerReleasesTableWithActions'
import { FoodTrucksTableWithActions } from '@/components/FoodTrucksTableWithActions'
import { HappyHourDealsTableWithActions } from '@/components/HappyHourDealsTableWithActions'
import { EventSyncControl } from '@/components/admin/EventSyncControl'
import { CrawlerDiscoveryControl } from '@/components/admin/CrawlerDiscoveryControl'
import { BeerReleaseDiscoveryControl } from '@/components/admin/BeerReleaseDiscoveryControl'
import type { SourceConfig } from '@/lib/crawlerTypes'

/** UUID → crawler source config for breweries with known crawlers. */
const BREWERY_CRAWLERS: Record<string, SourceConfig> = {
}

/** Squarespace config for Goat Patch Brewing (all locations share one collection). */
function goatPatchConfig(locationHint: string): SourceConfig {
  return {
    type: 'squarespace',
    siteBase: 'https://www.goatpatchbrewing.com',
    collectionId: '6adf9cc4bb3ded75c3a4f312',
    crumbPage: 'https://www.goatpatchbrewing.com/events-food-trucks',
    locationHint,
    foodTrucks: true,
  }
}

interface BreweriesEventsRegionContentProps {
  regionBreweries: BreweryWithData[]
  sectionHeading: string
  regionLabel: string
  /** Brewery staff: hide "Add brewery" and empty-state copy about creating one. */
  hideAddBrewery?: boolean
  hideTechnicalIds?: boolean
  /** Brewery staff: hide proposed event / beer tables. */
  hideProposed?: boolean
}

export function BreweriesEventsRegionContent({
  regionBreweries,
  sectionHeading,
  regionLabel,
  hideAddBrewery = false,
  hideTechnicalIds = false,
  hideProposed = false,
}: BreweriesEventsRegionContentProps) {
  const sorted = [...regionBreweries].sort((a, b) =>
    a.brewery.name.localeCompare(b.brewery.name)
  )

  // Collect crawler controls split into Goat Patch and all others
  const goatPatchCrawlers: React.ReactNode[] = []
  const otherCrawlers: React.ReactNode[] = []
  for (const { brewery } of sorted) {
    const crawlerConfig = BREWERY_CRAWLERS[brewery.id]
    const isGoatPatch = brewery.name.toLowerCase().includes('goat patch')
    const goatPatchLocationHint = isGoatPatch
      ? (brewery.name.match(/\(([^)]+)\)/)?.[1] ?? brewery.location ?? brewery.name)
      : null
    if (crawlerConfig) {
      const node = (
        <EventSyncControl
          key={`crawler-${brewery.id}`}
          breweryId={brewery.id}
          config={crawlerConfig}
          title={`Sync ${brewery.name} Events`}
          description={`Fetches upcoming events from the ${crawlerConfig.type} source and adds new ones. Already-added events are skipped.`}
        />
      )
      if (isGoatPatch) goatPatchCrawlers.push(node)
      else otherCrawlers.push(node)
    }
    if (isGoatPatch && goatPatchLocationHint) {
      goatPatchCrawlers.push(
        <EventSyncControl
          key={`goatpatch-${brewery.id}`}
          breweryId={brewery.id}
          config={goatPatchConfig(goatPatchLocationHint)}
          title={`Sync Goat Patch Events & Trucks`}
          description={`Fetches events and food trucks from Squarespace for ${goatPatchLocationHint}. Already-added entries are skipped.`}
        />
      )
    }
  }
  const hasCrawlers = goatPatchCrawlers.length > 0 || otherCrawlers.length > 0

  return (
    <div className="space-y-10">
      {!hideTechnicalIds ? (
        <h2
          className="text-2xl font-bold"
          style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          {sectionHeading}
        </h2>
      ) : null}

      {hideAddBrewery ? null : <AddBreweryControl regionLabel={regionLabel} />}

      {!hideTechnicalIds && hasCrawlers && (
        <div className="space-y-3">
          <h3
            className="text-sm font-semibold uppercase tracking-widest"
            style={{ color: Colors.textSecondary, fontFamily: 'var(--font-be-vietnam-pro)' }}
          >
            Website Crawlers
          </h3>
          {goatPatchCrawlers.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
              {goatPatchCrawlers}
            </div>
          )}
          {otherCrawlers.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
              {otherCrawlers}
            </div>
          )}
        </div>
      )}

      {sorted.length === 0 ? (
        <p className="text-sm" style={{ color: Colors.textSecondary }}>
          {hideAddBrewery
            ? 'No brewery content loaded for this location.'
            : 'No breweries in this region yet. Use Add brewery above to create one.'}
        </p>
      ) : (
        sorted.map(
          ({
            brewery,
            hours,
            events,
            proposedEvents,
            proposedBeerReleases,
            releases,
            foodTrucks,
            happyHourDeals,
          }) => {
            return (
              <div
                key={brewery.id}
                id={breweryAnchorId(brewery.id)}
                className="space-y-4 scroll-mt-24"
              >
                {!hideTechnicalIds ? (
                  <div className="space-y-1">
                    <h3
                      className="text-xl font-semibold"
                      style={{ color: Colors.textPrimary }}
                    >
                      {brewery.name}
                    </h3>
                    <p
                      className="text-xs font-mono"
                      style={{ color: Colors.textSecondary }}
                      title="Brewery UUID"
                    >
                      {brewery.id}
                    </p>
                    <p className="text-sm" style={{ color: Colors.textSecondary }}>
                      {(() => {
                        const label = formatInstagramLabel(brewery.instagram)
                        const href = formatInstagramHref(brewery.instagram)
                        if (!label || !href) {
                          return (
                            <span style={{ color: Colors.textMuted }}>Instagram · Not set</span>
                          )
                        }
                        return (
                          <>
                            Instagram ·{' '}
                            <a
                              href={href}
                              target="_blank"
                              rel="noreferrer"
                              className="underline hover:opacity-80"
                              style={{ color: Colors.primaryDark }}
                            >
                              {label}
                            </a>
                          </>
                        )
                      })()}
                    </p>
                  </div>
                ) : null}

                <BreweryAdminDetails
                  brewery={brewery}
                  hours={hours}
                  customerFacing={hideTechnicalIds}
                />

                {!hideTechnicalIds && brewery.website && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl">
                    {!BREWERY_CRAWLERS[brewery.id] && !brewery.name.toLowerCase().includes('goat patch') && (
                      <CrawlerDiscoveryControl
                        breweryId={brewery.id}
                        breweryName={brewery.name}
                        websiteUrl={brewery.website}
                      />
                    )}
                    <BeerReleaseDiscoveryControl
                      breweryId={brewery.id}
                      breweryName={brewery.name}
                      websiteUrl={brewery.website}
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start overflow-x-hidden">
                  <div className="min-w-0">
                    <EventsTableWithDelete
                      events={adminVisibleEvents(events)}
                      title={hideTechnicalIds ? 'Events' : 'Events (events_base)'}
                      breweryId={brewery.id}
                    />
                  </div>
                  {!hideProposed ? (
                    <div className="min-w-0">
                      <ProposedEventsTable
                        proposed={proposedEvents.filter((proposed) =>
                          proposed.event_date?.trim()
                            ? shouldShowEventInAdmin({
                                event_date: proposed.event_date,
                                is_recurring: Boolean(proposed.is_recurring),
                                is_recurring_biweekly: Boolean(proposed.is_recurring_biweekly),
                                is_recurring_monthly: Boolean(proposed.is_recurring_monthly),
                              })
                            : true
                        )}
                        title="Proposed events (proposed_events)"
                      />
                    </div>
                  ) : null}
                  <div className="min-w-0">
                    <FoodTrucksTableWithActions
                      foodTrucks={foodTrucks}
                      title="Food trucks"
                      breweryId={brewery.id}
                    />
                  </div>
                  <div className="min-w-0">
                    <BeerReleasesTableWithActions
                      releases={releases}
                      title="Beer releases"
                      breweryId={brewery.id}
                    />
                  </div>
                  {!hideProposed ? (
                    <div className="min-w-0">
                      <ProposedBeerReleasesTable
                        proposed={proposedBeerReleases.filter((p) => {
                          if (!p.release_date) return true
                          const cutoff = new Date()
                          cutoff.setDate(cutoff.getDate() - 7)
                          return new Date(p.release_date) >= cutoff
                        })}
                        title="Proposed beers (proposed_beer_releases)"
                      />
                    </div>
                  ) : null}
                  <div className="min-w-0">
                    <HappyHourDealsTableWithActions
                      deals={happyHourDeals}
                      title="Happy hour & deals"
                      breweryId={brewery.id}
                    />
                  </div>
                </div>
              </div>
            )
          }
        )
      )}
    </div>
  )
}
