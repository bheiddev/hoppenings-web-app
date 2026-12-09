import {
  getAllBreweriesWithSlugs,
  getBreweryHoursByBreweryIds,
  type BreweryWithSlug,
} from '@/lib/breweries'
import { getReleaseListDateBounds } from '@/lib/contentExpiry'
import { filterBreweryFoodTrucksForDisplay } from '@/lib/foodTrucks'
import { sortHappyHourDeals } from '@/lib/happyHourDeals'
import { supabase } from '@/lib/supabase'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { expandRecurringEvents, isEventInPast } from '@/lib/utils'
import {
  Brewery,
  BreweryHours,
  Event,
  BeerRelease,
  FoodTruck,
  HappyHourDeal,
  ProposedEvent,
  ProposedBeerRelease,
} from '@/types/supabase'

export type BreweryWithData = {
  brewery: Brewery
  hours: BreweryHours | null
  events: Event[]
  proposedEvents: ProposedEvent[]
  proposedBeerReleases: ProposedBeerRelease[]
  releases: BeerRelease[]
  foodTrucks: FoodTruck[]
  happyHourDeals: HappyHourDeal[]
}

/** Normalized key for breweries with no Region set (displayed as "Other") */
export const UNASSIGNED_REGION_KEY = '__unassigned__'

export function bucketForRegion(region: string | null): { normKey: string; displayLabel: string } {
  const trimmed = region?.trim()
  if (!trimmed) {
    return { normKey: UNASSIGNED_REGION_KEY, displayLabel: 'Other' }
  }
  return { normKey: trimmed.toLowerCase(), displayLabel: trimmed }
}

export function regionSlugFromBucket(normKey: string, displayLabel: string): string {
  if (normKey === UNASSIGNED_REGION_KEY) return 'other'
  const slug = displayLabel
    .trim()
    .toLowerCase()
    .replace(/[/\s]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  if (slug) return slug
  return normKey.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'region'
}

export function breweryAnchorId(breweryId: string): string {
  return `brewery-${breweryId}`
}

export type RegionBucket = {
  normKey: string
  displayLabel: string
  sectionHeading: string
  slug: string
}

export function buildRegionBuckets(breweriesWithData: BreweryWithData[]): RegionBucket[] {
  const labelByNorm = new Map<string, string>()
  for (const row of breweriesWithData) {
    const { normKey, displayLabel } = bucketForRegion(row.brewery.Region ?? null)
    if (!labelByNorm.has(normKey)) labelByNorm.set(normKey, displayLabel)
  }
  const keys = [...labelByNorm.keys()].sort((a, b) => {
    if (a === UNASSIGNED_REGION_KEY) return 1
    if (b === UNASSIGNED_REGION_KEY) return -1
    return (labelByNorm.get(a) || '').localeCompare(labelByNorm.get(b) || '', undefined, {
      sensitivity: 'base',
    })
  })
  return keys.map((normKey) => {
    const displayLabel = labelByNorm.get(normKey) || 'Other'
    return {
      normKey,
      displayLabel,
      sectionHeading: `${displayLabel} Breweries`,
      slug: regionSlugFromBucket(normKey, displayLabel),
    }
  })
}

export function groupByRegion(breweriesWithData: BreweryWithData[]): Map<string, BreweryWithData[]> {
  const map = new Map<string, BreweryWithData[]>()
  for (const row of breweriesWithData) {
    const { normKey } = bucketForRegion(row.brewery.Region ?? null)
    if (!map.has(normKey)) map.set(normKey, [])
    map.get(normKey)!.push(row)
  }
  return map
}

export function findRegionBucketBySlug(
  slug: string,
  buckets: RegionBucket[]
): RegionBucket | undefined {
  return buckets.find((b) => b.slug === slug)
}

export async function getRegionBucketsFromBreweries(): Promise<RegionBucket[]> {
  const breweries = await getAllBreweriesWithSlugs({ refreshImages: false })
  const light: BreweryWithData[] = breweries.map((brewery) => ({
    brewery,
    hours: null,
    events: [],
    proposedEvents: [],
    proposedBeerReleases: [],
    releases: [],
    foodTrucks: [],
    happyHourDeals: [],
  }))
  return buildRegionBuckets(light)
}

function getAdminReadClient() {
  return getSupabaseAdmin() ?? supabase
}

function chunkIds(ids: string[], size = 80): string[][] {
  const out: string[][] = []
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size))
  return out
}

/** PostgREST returns at most 1000 rows. A single oldest-first page was hiding every current Colorado Springs event. */
const SUPABASE_PAGE_SIZE = 1000

async function fetchAllPages<T>(
  queryPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = []
  let offset = 0
  while (true) {
    const { data, error } = await queryPage(offset, offset + SUPABASE_PAGE_SIZE - 1)
    if (error) return { data: rows, error }
    const page = data ?? []
    rows.push(...page)
    if (page.length < SUPABASE_PAGE_SIZE) break
    offset += SUPABASE_PAGE_SIZE
  }
  return { data: rows, error: null }
}

function normalizeDealDateValue(value: unknown): string | null {
  if (value == null) return null
  const raw = String(value).trim()
  if (!raw) return null
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10)
  return null
}

function mapHappyHourRows(data: Record<string, unknown>[]): HappyHourDeal[] {
  const deals = data.map((row) => ({
    id: row.id as string,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    brewery_id: row.brewery_id as string,
    deal_date: normalizeDealDateValue(row.deal_date),
    day_of_week: row.day_of_week as HappyHourDeal['day_of_week'],
    time_start: row.time_start == null ? null : Number(row.time_start),
    time_end: row.time_end == null ? null : Number(row.time_end),
    title: row.title as string,
    description: (row.description as string | null) ?? null,
  }))
  return sortHappyHourDeals(
    deals.map((deal) => ({
      ...deal,
      time_start: Number.isFinite(deal.time_start as number) ? deal.time_start : null,
      time_end: Number.isFinite(deal.time_end as number) ? deal.time_end : null,
    }))
  )
}

/**
 * Admin content graph. Batches by table (chunked) instead of ~6 concurrent
 * queries per brewery, which was saturating the Supabase pool on every save.
 */
export async function getBreweriesWithEvents(options?: {
  regionSlug?: string
  /** When set, only these brewery IDs (e.g. brewery-staff scope). */
  breweryIds?: string[]
}): Promise<BreweryWithData[]> {
  const breweries = await getAllBreweriesWithSlugs({ refreshImages: false })

  let scoped: BreweryWithSlug[] = breweries
  if (options?.breweryIds?.length) {
    const allow = new Set(options.breweryIds)
    scoped = breweries.filter((b) => allow.has(b.id))
  } else if (options?.regionSlug) {
    const buckets = buildRegionBuckets(
      breweries.map((brewery) => ({
        brewery,
        hours: null,
        events: [],
        proposedEvents: [],
        proposedBeerReleases: [],
        releases: [],
        foodTrucks: [],
        happyHourDeals: [],
      }))
    )
    const bucket = findRegionBucketBySlug(options.regionSlug, buckets)
    if (!bucket) return []
    scoped = breweries.filter(
      (b) => bucketForRegion(b.Region ?? null).normKey === bucket.normKey
    )
  }

  const ids = scoped.map((b) => b.id)
  if (ids.length === 0) return []

  const hoursByBrewery = await getBreweryHoursByBreweryIds(ids)
  const eventsBy = new Map<string, Event[]>(ids.map((id) => [id, []]))
  const proposedEventsBy = new Map<string, ProposedEvent[]>(ids.map((id) => [id, []]))
  const proposedReleasesBy = new Map<string, ProposedBeerRelease[]>(ids.map((id) => [id, []]))
  const releasesBy = new Map<string, BeerRelease[]>(ids.map((id) => [id, []]))
  const trucksBy = new Map<string, FoodTruck[]>(ids.map((id) => [id, []]))
  const dealsBy = new Map<string, HappyHourDeal[]>(ids.map((id) => [id, []]))
  const idSet = new Set(ids)
  const admin = getAdminReadClient()
  const { fromYmd, toYmd } = getReleaseListDateBounds()

  for (const chunk of chunkIds(ids)) {
    const inList = chunk.join(',')
    const [eventsRes, releasesRes, trucksRes, dealsRes, proposedEventsRes, proposedReleasesRes] =
      await Promise.all([
        fetchAllPages((from, to) =>
          supabase
            .from('events_base')
            .select(
              `
            id, created_at, title, brewery_id, event_date, start_time, end_time, cost,
            is_recurring, is_recurring_biweekly, is_recurring_monthly, description, featured,
            breweries ( id, name, location )
          `
            )
            .in('brewery_id', chunk)
            .order('event_date', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to)
        ),
        supabase
          .from('beer_releases_base')
          .select(
            `
            id, created_at, beer_name, "ABV", "Type", description,
            brewery_id, brewery_id2, brewery_id3, release_date,
            breweries!beer_releases_brewery_id_fkey ( id, name, location )
          `
          )
          .or(`brewery_id.in.(${inList}),brewery_id2.in.(${inList}),brewery_id3.in.(${inList})`)
          .not('release_date', 'is', null)
          .gte('release_date', fromYmd)
          .lte('release_date', toYmd)
          .order('release_date', { ascending: false }),
        supabase
          .from('food_trucks')
          .select('id, created_at, brewery_id, name, permanent, date, closed')
          .in('brewery_id', chunk)
          .order('date', { ascending: true }),
        supabase
          .from('happy_hour_deals')
          .select(
            'id, created_at, updated_at, brewery_id, deal_date, day_of_week, time_start, time_end, title, description'
          )
          .in('brewery_id', chunk),
        admin
          .from('proposed_events')
          .select(
            'id, created_at, title, description, brewery_id, event_date, start_time, brewery_id2, brewery_id3, cost, end_time, featured, is_recurring, is_recurring_biweekly, is_recurring_monthly'
          )
          .or(`brewery_id.in.(${inList}),brewery_id2.in.(${inList}),brewery_id3.in.(${inList})`)
          .order('event_date', { ascending: true }),
        admin
          .from('proposed_beer_releases')
          .select(
            'id, created_at, beer_name, description, brewery_id, "ABV", "Type", release_date, brewery_id2, brewery_id3'
          )
          .or(`brewery_id.in.(${inList}),brewery_id2.in.(${inList}),brewery_id3.in.(${inList})`)
          .order('release_date', { ascending: true }),
      ])

    if (eventsRes.error) console.error('Batch events fetch failed:', eventsRes.error.message)
    if (releasesRes.error) console.error('Batch releases fetch failed:', releasesRes.error.message)
    if (trucksRes.error) console.error('Batch food trucks fetch failed:', trucksRes.error.message)
    if (dealsRes.error) console.error('Batch happy hours fetch failed:', dealsRes.error.message)
    if (proposedEventsRes.error) {
      console.error('Batch proposed events fetch failed:', proposedEventsRes.error.message)
    }
    if (proposedReleasesRes.error) {
      console.error('Batch proposed releases fetch failed:', proposedReleasesRes.error.message)
    }

    for (const row of eventsRes.data ?? []) {
      const event: Event = {
        id: row.id,
        created_at: row.created_at,
        title: row.title,
        description: row.description,
        brewery_id: row.brewery_id,
        event_date: row.event_date,
        start_time: row.start_time,
        end_time: row.end_time,
        cost: row.cost,
        is_recurring: row.is_recurring || false,
        is_recurring_biweekly: row.is_recurring_biweekly || false,
        is_recurring_monthly: row.is_recurring_monthly || false,
        recurrence_pattern: null,
        featured: row.featured || false,
        breweries: {
          id: (row.breweries as { id?: string } | null)?.id || '',
          name: (row.breweries as { name?: string } | null)?.name || '',
          location: (row.breweries as { location?: string | null } | null)?.location || null,
        },
      }
      eventsBy.get(event.brewery_id)?.push(event)
    }

    for (const row of releasesRes.data ?? []) {
      const release: BeerRelease = {
        id: row.id,
        created_at: row.created_at,
        beer_name: row.beer_name,
        ABV: row.ABV,
        Type: row.Type,
        description: row.description,
        brewery_id: row.brewery_id,
        brewery_id2: row.brewery_id2,
        brewery_id3: row.brewery_id3,
        release_date: row.release_date,
        breweries: {
          id: (row.breweries as { id?: string } | null)?.id || '',
          name: (row.breweries as { name?: string } | null)?.name || '',
          location: (row.breweries as { location?: string | null } | null)?.location || null,
        },
      }
      for (const breweryId of [release.brewery_id, release.brewery_id2, release.brewery_id3]) {
        if (!breweryId || !idSet.has(breweryId)) continue
        const list = releasesBy.get(breweryId)
        if (list && list.length < 50 && !list.some((r) => r.id === release.id)) list.push(release)
      }
    }

    for (const row of trucksRes.data ?? []) {
      const breweryId = row.brewery_id as string
      trucksBy.get(breweryId)?.push({
        id: row.id,
        created_at: row.created_at,
        brewery_id: breweryId,
        name: row.name,
        permanent: row.permanent,
        date: row.date,
        closed: row.closed,
      } as FoodTruck)
    }

    for (const deal of mapHappyHourRows((dealsRes.data ?? []) as Record<string, unknown>[])) {
      dealsBy.get(deal.brewery_id)?.push(deal)
    }

    for (const row of proposedEventsRes.data ?? []) {
      const event: ProposedEvent = {
        id: row.id,
        created_at: row.created_at,
        title: row.title ?? null,
        description: row.description ?? null,
        brewery_id: row.brewery_id ?? null,
        event_date: row.event_date ?? null,
        start_time: row.start_time ?? null,
        brewery_id2: row.brewery_id2 ?? null,
        brewery_id3: row.brewery_id3 ?? null,
        cost: row.cost ?? null,
        end_time: row.end_time ?? null,
        featured: row.featured ?? null,
        is_recurring: row.is_recurring ?? null,
        is_recurring_biweekly: row.is_recurring_biweekly ?? null,
        is_recurring_monthly: row.is_recurring_monthly ?? null,
      }
      if (event.event_date?.trim() && isEventInPast(event.event_date)) continue
      for (const breweryId of [event.brewery_id, event.brewery_id2, event.brewery_id3]) {
        if (!breweryId || !idSet.has(breweryId)) continue
        const list = proposedEventsBy.get(breweryId)
        if (list && !list.some((e) => e.id === event.id)) list.push(event)
      }
    }

    for (const row of proposedReleasesRes.data ?? []) {
      const release: ProposedBeerRelease = {
        id: row.id,
        created_at: row.created_at,
        beer_name: row.beer_name ?? null,
        description: row.description ?? null,
        brewery_id: row.brewery_id ?? null,
        ABV: row.ABV ?? null,
        Type: row.Type ?? null,
        release_date: row.release_date ?? null,
        brewery_id2: row.brewery_id2 ?? null,
        brewery_id3: row.brewery_id3 ?? null,
      }
      for (const breweryId of [release.brewery_id, release.brewery_id2, release.brewery_id3]) {
        if (!breweryId || !idSet.has(breweryId)) continue
        const list = proposedReleasesBy.get(breweryId)
        if (list && !list.some((r) => r.id === release.id)) list.push(release)
      }
    }
  }

  return scoped.map((brewery) => ({
    brewery,
    hours: hoursByBrewery.get(brewery.id) ?? null,
    events: expandRecurringEvents(eventsBy.get(brewery.id) ?? []),
    proposedEvents: proposedEventsBy.get(brewery.id) ?? [],
    proposedBeerReleases: proposedReleasesBy.get(brewery.id) ?? [],
    releases: releasesBy.get(brewery.id) ?? [],
    foodTrucks: filterBreweryFoodTrucksForDisplay(trucksBy.get(brewery.id) ?? []),
    happyHourDeals: dealsBy.get(brewery.id) ?? [],
  }))
}
