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
import { GoatPatchEventsControl } from '@/components/admin/GoatPatchEventsControl'
import { GoatPatchOnTapControl } from '@/components/admin/GoatPatchOnTapControl'
import { GoatPatchFoodTrucksControl } from '@/components/admin/GoatPatchFoodTrucksControl'
import { PeaksNPinesEventsControl } from '@/components/admin/PeaksNPinesEventsControl'
import { LostTavernEventsControl } from '@/components/admin/LostTavernEventsControl'
import { NazarethBrewEventsControl } from '@/components/admin/NazarethBrewEventsControl'
import { RisingRiverEventsControl } from '@/components/admin/RisingRiverEventsControl'

/** Breweries that have a dedicated events page URL to crawl. */
const BREWERY_CRAWL_URLS: Record<string, string> = {
  'ecb3a9b9-2371-4898-9c21-aba95b9f522f': 'https://peaksnpinesbrewery.com/fountain',
  'bc2190af-9eeb-4b0a-9f41-22f63e7fd346': 'https://peaksnpinesbrewery.com/colorado-springs',
}

/** Nazareth Brew Co brewery ID — uses Elfsight widget sync. */
const NAZARETH_BREW_ID = 'REPLACE_WITH_NAZARETH_BREW_CO_UUID'

/** Rising River Brewing brewery ID — uses Wix SSR event list. */
const RISING_RIVER_ID = 'REPLACE_WITH_RISING_RIVER_UUID'

const LOST_TAVERN_CALENDAR_PAGE = 'https://www.losttavernbrewing.com/lost-tavern-calendar'

/** Lost Tavern brewery IDs → calendar index on the unified calendar page (0=Hellertown, 1=Bethlehem). */
const BREWERY_LOST_TAVERN: Record<string, number> = {
  '261731fc-992c-4b62-b14f-d6b1c26a2457': 0,
  'b09953de-fcdb-4b6a-a3a3-cf0a3501f347': 1,
}

interface BreweriesEventsRegionContentProps {
  regionBreweries: BreweryWithData[]
  sectionHeading: string
  regionLabel: string
  /** Brewery staff: hide “Add brewery” and empty-state copy about creating one. */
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
          }) => (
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

              {!hideTechnicalIds && brewery.name.toLowerCase().includes('goat patch') && (() => {
                const locationHint = brewery.name.match(/\(([^)]+)\)/)?.[1] ?? brewery.location ?? brewery.name
                return (
                  <>
                    <GoatPatchEventsControl
                      breweryId={brewery.id}
                      locationHint={locationHint}
                    />
                    <GoatPatchFoodTrucksControl
                      breweryId={brewery.id}
                      locationHint={locationHint}
                    />
                  </>
                )
              })()}
              {!hideTechnicalIds && brewery.name.toLowerCase().includes('goat patch') && brewery.name.toLowerCase().includes('lincoln') && (
                <GoatPatchOnTapControl breweryId={brewery.id} />
              )}
              {!hideTechnicalIds && BREWERY_CRAWL_URLS[brewery.id] && (
                <PeaksNPinesEventsControl
                  breweryId={brewery.id}
                  pageUrl={BREWERY_CRAWL_URLS[brewery.id]}
                />
              )}
              {!hideTechnicalIds && brewery.id === NAZARETH_BREW_ID && (
                <NazarethBrewEventsControl breweryId={brewery.id} />
              )}
              {!hideTechnicalIds && brewery.id === RISING_RIVER_ID && (
                <RisingRiverEventsControl breweryId={brewery.id} />
              )}
              {!hideTechnicalIds && brewery.id in BREWERY_LOST_TAVERN && (
                <LostTavernEventsControl
                  breweryId={brewery.id}
                  pageUrl={LOST_TAVERN_CALENDAR_PAGE}
                  calendarIndex={BREWERY_LOST_TAVERN[brewery.id]}
                />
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
                      proposed={proposedBeerReleases}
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
        )
      )}
    </div>
  )
}
