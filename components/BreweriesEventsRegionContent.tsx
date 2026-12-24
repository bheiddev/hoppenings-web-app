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
import type { SourceConfig } from '@/lib/crawlerTypes'

/** UUID → crawler source config for breweries with known crawlers. */
const BREWERY_CRAWLERS: Record<string, SourceConfig> = {
  // Lost Tavern – Hellertown (calendar index 0)
  '261731fc-992c-4b62-b14f-d6b1c26a2457': {
    type: 'ical',
    pageUrl: 'https://www.losttavernbrewing.com/lost-tavern-calendar',
    calendarIndex: 0,
  },
  // Lost Tavern – Bethlehem (calendar index 1)
  'b09953de-fcdb-4b6a-a3a3-cf0a3501f347': {
    type: 'ical',
    pageUrl: 'https://www.losttavernbrewing.com/lost-tavern-calendar',
    calendarIndex: 1,
  },
  // Seven Sirens Brewing Company
  'cfcb9b12-64ea-4792-8afc-e5133601f7d0': {
    type: 'html-page',
    pageUrl: 'https://www.sevensirens.beer/pages/live-music',
  },
  // Nazareth Brew Co
  '4e9903d3-82f5-4f02-b5f4-6727070f5e7f': {
    type: 'elfsight',
    widgetId: '0c171464-a172-4afe-b968-f35b8e3bd482',
    pageUrl: 'https://www.nazarethbrewco.com/eventcalendar',
  },
  // Rising River Brewing
  '843f6c35-cb20-4b24-b824-3eafb975bbad': {
    type: 'wix-ssr',
    pageUrl: 'https://www.risingriverbrewing.com/event-list',
  },
  // Yergey Brewing
  '885d8e85-396e-4efd-88f3-5bc28fbd085a': {
    type: 'google-calendar',
    calendarIds: [
      'e7e14hv2fitunn4ohnv4b3hr9k@group.calendar.google.com',
      'c_8135d10f85cf50f1019b797128930f0ec64acab83aa0d76cbed729fd667ad62a@group.calendar.google.com',
    ],
  },
  // Wishful Thinking Brewing Company
  '66975176-4d83-482c-83dd-3ffa976d79f5': {
    type: 'html-page',
    pageUrl: 'https://www.wishfulthinkingbeer.com/events',
  },
  // Peaks N Pines – Tutt (Colorado Springs)
  'bc2190af-9eeb-4b0a-9f41-22f63e7fd346': {
    type: 'html-page',
    pageUrl: 'https://peaksnpinesbrewery.com/colorado-springs',
  },
  // Peaks N Pines – Fountain
  'ecb3a9b9-2371-4898-9c21-aba95b9f522f': {
    type: 'html-page',
    pageUrl: 'https://peaksnpinesbrewery.com/fountain',
  },
  // Bristol Brewing Company (Colorado Springs)
  '3d0bd190-4af7-48c7-8609-f63b9e08abe8': {
    type: 'tribe',
    pageUrl: 'https://www.bristolbrewing.com/events/',
  },
  // Voodoo Brewing Co. – Colorado Springs
  '7da27d75-842c-4990-9085-3fdb4faaea41': {
    type: 'popmenu',
    siteBase: 'https://coloradosprings.voodoobrewery.com',
    sectionId: 4311150,
    operationId: 'PopmenuClient/9988c0739c70da0a9146abf594cdacb3',
  },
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

                {!hideTechnicalIds && !BREWERY_CRAWLERS[brewery.id] && !brewery.name.toLowerCase().includes('goat patch') && brewery.website && (
                  <div className="max-w-sm">
                    <CrawlerDiscoveryControl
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
