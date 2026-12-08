import { BreweriesEventsBreweryBreakdown } from '@/components/BreweriesEventsBreweryBreakdown'
import { BreweriesEventsRegionContent } from '@/components/BreweriesEventsRegionContent'
import { BreweriesEventsUpcomingByDate } from '@/components/BreweriesEventsUpcomingByDate'
import type { BreweryWithData } from '@/lib/breweriesEventsRegions'

export function RegionAdminPanel({
  regionBreweries,
  regionLabel,
  sectionHeading,
  hideAddBrewery = false,
  hideTechnicalIds = false,
  hideProposed = false,
  hideDayOverview = false,
}: {
  regionBreweries: BreweryWithData[]
  regionLabel: string
  sectionHeading: string
  hideAddBrewery?: boolean
  hideTechnicalIds?: boolean
  /** Brewery staff: hide proposed-event / proposed-beer review surfaces. */
  hideProposed?: boolean
  /** Brewery staff: skip the day-over-day week board (more useful for platform admins). */
  hideDayOverview?: boolean
}) {
  return (
    <div className="space-y-10">
      {!hideDayOverview ? (
        <BreweriesEventsUpcomingByDate
          regionBreweries={regionBreweries}
          title={`${regionLabel} · Today`}
          hideProposed={hideProposed}
        />
      ) : null}
      <BreweriesEventsBreweryBreakdown
        regionBreweries={regionBreweries}
        hideIds={hideTechnicalIds}
        hideProposed={hideProposed}
      />
      <BreweriesEventsRegionContent
        regionBreweries={regionBreweries}
        sectionHeading={sectionHeading}
        regionLabel={regionLabel}
        hideAddBrewery={hideAddBrewery}
        hideTechnicalIds={hideTechnicalIds}
        hideProposed={hideProposed}
      />
    </div>
  )
}
