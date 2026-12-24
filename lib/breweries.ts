import { supabase } from './supabase'
import { getSupabaseAdmin } from './supabaseAdmin'
import { Brewery, BreweryHours, Event, BeerRelease, FoodTruck, HappyHourDeal, ProposedEvent, ProposedBeerRelease, TaplistItem } from '@/types/supabase'
import { filterBreweryFoodTrucksForDisplay, foodTruckShowsOnDate } from '@/lib/foodTrucks'
import { sortHappyHourDeals } from '@/lib/happyHourDeals'
import { generateBrewerySlug, generateLegacyBrewerySlug } from './slug'
import {
  extractLegacyIdSuffix,
  idMatchesLegacySuffix,
  mapGetWithSlugAliases,
  slugIndexKeys,
} from './slugAliases'
import { expandRecurringEvents, getTodayMountainDateString, isEventInPast } from './utils'
import { getReleaseListDateBounds, isReleaseInIndexableWindow } from './contentExpiry'
import { ensureFreshBreweryImages } from './storageUrls'

/** Prefer service-role for admin inbox tables that may block anon RLS reads. */
function getAdminReadClient() {
  return getSupabaseAdmin() ?? supabase
}

export interface BreweryWithSlug extends Brewery {
  slug: string
  legacySlug: string
}

/**
 * Fetch all breweries and generate slugs
 * Used for static page generation
 */
export async function getAllBreweriesWithSlugs(options?: {
  /** Default true for public pages. Admin bulk loads should pass false to avoid mass URL writes. */
  refreshImages?: boolean
}): Promise<BreweryWithSlug[]> {
  const refreshImages = options?.refreshImages !== false
  try {
    const { data, error } = await supabase
      .from('breweries')
      .select('*')
      .order('name', { ascending: true })

    if (error) {
      console.error('Error fetching breweries:', error)
      return []
    }

    if (!data) return []

    const toSlugRow = (brewery: Brewery): BreweryWithSlug => {
      const slug = generateBrewerySlug(
        brewery.name,
        brewery.location ?? null,
        brewery.id
      )
      const legacySlug = generateLegacyBrewerySlug(
        brewery.name,
        brewery.location ?? null,
        brewery.id
      )
      return { ...brewery, slug, legacySlug }
    }

    if (!refreshImages) {
      return data.map((brewery: Brewery) => toSlugRow(brewery))
    }

    // Refresh signed storage URLs (brewery-images is private; tokens expire ~yearly).
    const breweriesWithSlugs: BreweryWithSlug[] = await Promise.all(
      data.map(async (brewery: Brewery) => {
        const withFreshImages = await ensureFreshBreweryImages(brewery)
        const slug = generateBrewerySlug(
          withFreshImages.name,
          withFreshImages.location,
          withFreshImages.id
        )
        const legacySlug = generateLegacyBrewerySlug(
          withFreshImages.name,
          withFreshImages.location,
          withFreshImages.id
        )

        return {
          ...withFreshImages,
          slug,
          legacySlug,
        }
      })
    )

    return breweriesWithSlugs
  } catch (error) {
    console.error('Error fetching breweries with slugs:', error)
    return []
  }
}

/**
 * Get a single brewery by slug (current, legacy, or old location-token aliases).
 */
export async function getBreweryBySlug(slug: string): Promise<BreweryWithSlug | null> {
  const allBreweries = await getAllBreweriesWithSlugs()
  const index = new Map<string, BreweryWithSlug>()
  for (const brewery of allBreweries) {
    for (const key of slugIndexKeys(brewery.slug)) index.set(key, brewery)
    for (const key of slugIndexKeys(brewery.legacySlug)) index.set(key, brewery)
  }
  const hit = mapGetWithSlugAliases(index, slug)
  if (hit) return hit
  const suffix = extractLegacyIdSuffix(slug)
  if (!suffix) return null
  return allBreweries.find((b) => idMatchesLegacySuffix(b.id, suffix)) ?? null
}

/** Get a single brewery by id (includes generated slug). */
export async function getBreweryById(id: string): Promise<BreweryWithSlug | null> {
  const allBreweries = await getAllBreweriesWithSlugs()
  return allBreweries.find((brewery) => brewery.id === id) ?? null
}

export type BreweryMapPoint = {
  id: string
  name: string
  slug: string
  latitude: number
  longitude: number
  location: string | null
}

/** Lightweight brewery rows with coordinates for nearby-map UI (skips image refresh). */
export async function getBreweriesForNearbyMap(): Promise<BreweryMapPoint[]> {
  try {
    const { data, error } = await supabase
      .from('breweries')
      .select('id, name, location, latitude, longitude')
      .not('latitude', 'is', null)
      .not('longitude', 'is', null)
      .order('name', { ascending: true })

    if (error) {
      console.error('Error fetching breweries for map:', error)
      return []
    }

    return (data ?? [])
      .filter(
        (row): row is typeof row & { latitude: number; longitude: number } =>
          row.latitude != null && row.longitude != null
      )
      .map((row) => ({
        id: row.id,
        name: row.name,
        slug: generateBrewerySlug(row.name, row.location, row.id),
        latitude: row.latitude,
        longitude: row.longitude,
        location: row.location ?? null,
      }))
  } catch (error) {
    console.error('Error fetching breweries for map:', error)
    return []
  }
}

/**
 * Get brewery hours
 */
export async function getBreweryHours(breweryId: string): Promise<BreweryHours | null> {
  try {
    const { data, error } = await getAdminReadClient()
      .from('brewery_hours')
      .select('*')
      .eq('brewery_id', breweryId)
      .maybeSingle()

    if (error) {
      // Only log non-404 errors (PGRST116 is "no rows found" which is expected for some breweries)
      if (error.code !== 'PGRST116') {
        console.error('Error fetching brewery hours:', error)
      }
      return null
    }

    return data
  } catch (error) {
    console.error('Error fetching brewery hours:', error)
    return null
  }
}

/** Batch-fetch hours for many breweries (admin region loads). */
export async function getBreweryHoursByBreweryIds(
  breweryIds: string[]
): Promise<Map<string, BreweryHours>> {
  const map = new Map<string, BreweryHours>()
  if (breweryIds.length === 0) return map

  const CHUNK_SIZE = 80
  try {
    for (let i = 0; i < breweryIds.length; i += CHUNK_SIZE) {
      const chunk = breweryIds.slice(i, i + CHUNK_SIZE)
      const { data, error } = await getAdminReadClient()
        .from('brewery_hours')
        .select('*')
        .in('brewery_id', chunk)

      if (error) {
        console.error('Error fetching brewery hours batch:', error)
        continue
      }

      for (const row of data ?? []) {
        if (row.brewery_id) map.set(row.brewery_id, row as BreweryHours)
      }
    }
  } catch (error) {
    console.error('Error fetching brewery hours batch:', error)
  }

  return map
}

/**
 * Get brewery events (expanded recurring events)
 */
export async function getBreweryEvents(breweryId: string): Promise<Event[]> {
  try {
    const { data, error } = await supabase
      .from('events_base')
      .select(`
        id,
        created_at,
        title,
        brewery_id,
        event_date,
        start_time,
        end_time,
        cost,
        is_recurring,
        is_recurring_biweekly,
        is_recurring_monthly,
        description,
        featured,
        breweries (
          id,
          name,
          location
        )
      `)
      .eq('brewery_id', breweryId)
      .order('event_date', { ascending: true })

    if (error) {
      console.error('Error fetching brewery events:', error)
      return []
    }

    if (!data) return []

    // Map to Event type
    const events = data.map((event: any) => ({
      id: event.id,
      created_at: event.created_at,
      title: event.title,
      description: event.description,
      brewery_id: event.brewery_id,
      event_date: event.event_date,
      start_time: event.start_time,
      end_time: event.end_time,
      cost: event.cost,
      is_recurring: event.is_recurring || false,
      is_recurring_biweekly: event.is_recurring_biweekly || false,
      is_recurring_monthly: event.is_recurring_monthly || false,
      recurrence_pattern: null,
      featured: event.featured || false,
      breweries: {
        id: event.breweries?.id || '',
        name: event.breweries?.name || '',
        location: event.breweries?.location || null
      }
    })) as Event[]

    // Expand recurring events
    return expandRecurringEvents(events)
  } catch (error) {
    console.error('Error fetching brewery events:', error)
    return []
  }
}

/**
 * Get brewery beer releases
 */
export async function getBreweryReleases(breweryId: string): Promise<BeerRelease[]> {
  try {
    const { fromYmd, toYmd } = getReleaseListDateBounds()

    const { data, error } = await supabase
      .from('beer_releases_base')
      .select(`
        id,
        created_at,
        beer_name,
        "ABV",
        "Type",
        description,
        brewery_id,
        brewery_id2,
        brewery_id3,
        release_date,
        breweries!beer_releases_brewery_id_fkey (
          id,
          name,
          location
        )
      `)
      .or(`brewery_id.eq.${breweryId},brewery_id2.eq.${breweryId},brewery_id3.eq.${breweryId}`)
      .not('release_date', 'is', null)
      .gte('release_date', fromYmd)
      .lte('release_date', toYmd)
      .order('release_date', { ascending: false })
      .limit(50)

    if (error) {
      console.error('Error fetching brewery releases:', error)
      return []
    }

    if (!data) return []

    const releases = data.map((release: any) => ({
      id: release.id,
      created_at: release.created_at,
      beer_name: release.beer_name,
      ABV: release.ABV,
      Type: release.Type,
      description: release.description,
      brewery_id: release.brewery_id,
      brewery_id2: release.brewery_id2,
      brewery_id3: release.brewery_id3,
      release_date: release.release_date,
      breweries: {
        id: release.breweries?.id || '',
        name: release.breweries?.name || '',
        location: release.breweries?.location || null
      }
    })) as BeerRelease[]

    return releases.filter((release) => isReleaseInIndexableWindow(release.release_date))
  } catch (error) {
    console.error('Error fetching brewery releases:', error)
    return []
  }
}

/**
 * Food trucks shown under a brewery: permanent trucks + upcoming date-specific ones.
 */
export async function getBreweryFoodTrucks(breweryId: string): Promise<FoodTruck[]> {
  try {
    const { data, error } = await supabase
      .from('food_trucks')
      .select('id, created_at, brewery_id, name, permanent, date, closed')
      .eq('brewery_id', breweryId)
      .order('date', { ascending: true })

    if (error) {
      console.error('Error fetching brewery food trucks:', error)
      return []
    }

    if (!data) return []

    const trucks = data.map((row) => ({
      id: row.id,
      created_at: row.created_at,
      brewery_id: row.brewery_id,
      name: row.name,
      permanent: row.permanent,
      date: row.date,
      closed: row.closed,
    })) as FoodTruck[]

    return filterBreweryFoodTrucksForDisplay(trucks)
  } catch (error) {
    console.error('Error fetching brewery food trucks:', error)
    return []
  }
}

/**
 * Recurring happy hour / deals for a brewery.
 */
function normalizeDealDateValue(value: unknown): string | null {
  if (value == null) return null
  const raw = String(value).trim()
  if (!raw) return null
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10)
  return null
}

function mapHappyHourDealRows(data: Record<string, unknown>[]): HappyHourDeal[] {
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

export async function getBreweryHappyHourDeals(breweryId: string): Promise<HappyHourDeal[]> {
  try {
    const { data, error } = await supabase
      .from('happy_hour_deals')
      .select(
        'id, created_at, updated_at, brewery_id, deal_date, day_of_week, time_start, time_end, title, description'
      )
      .eq('brewery_id', breweryId)

    if (error) {
      console.error('Error fetching brewery happy hour deals:', error)
      return []
    }

    if (!data) return []
    return mapHappyHourDealRows(data as Record<string, unknown>[])
  } catch (error) {
    console.error('Error fetching brewery happy hour deals:', error)
    return []
  }
}

/** Batch-fetch happy hour deals for many breweries (region hubs). */
export async function getHappyHourDealsForBreweryIds(
  breweryIds: string[]
): Promise<HappyHourDeal[]> {
  const unique = [...new Set(breweryIds.filter(Boolean))]
  if (unique.length === 0) return []

  try {
    const results: HappyHourDeal[] = []
    const chunkSize = 200
    for (let i = 0; i < unique.length; i += chunkSize) {
      const chunk = unique.slice(i, i + chunkSize)
      const { data, error } = await supabase
        .from('happy_hour_deals')
        .select(
          'id, created_at, updated_at, brewery_id, deal_date, day_of_week, time_start, time_end, title, description'
        )
        .in('brewery_id', chunk)

      if (error) {
        console.error('Error fetching happy hour deals for brewery ids:', error)
        continue
      }
      if (data?.length) {
        results.push(...mapHappyHourDealRows(data as Record<string, unknown>[]))
      }
    }
    return sortHappyHourDeals(results)
  } catch (error) {
    console.error('Error fetching happy hour deals for brewery ids:', error)
    return []
  }
}

export type BreweryTonightFood = {
  active: boolean
  label: string
  detail: string | null
  href?: string | null
}

/**
 * Resolve tonight's food truck: only active when a truck shows on today's Mountain date.
 */
export async function getBreweryTonightFood(
  breweryId: string,
  _hasKitchenFood?: boolean
): Promise<BreweryTonightFood> {
  try {
    const today = getTodayMountainDateString()
    const { data, error } = await supabase
      .from('food_trucks')
      .select('id, created_at, brewery_id, name, permanent, date, closed')
      .eq('brewery_id', breweryId)

    if (error) {
      console.error('Error fetching brewery food for tonight:', error)
      return {
        active: false,
        label: 'No food tonight',
        detail: null,
      }
    }

    const trucks = (data ?? []).map((row) => ({
      id: row.id,
      created_at: row.created_at,
      brewery_id: row.brewery_id,
      name: row.name,
      permanent: row.permanent,
      date: row.date,
      closed: row.closed,
    })) as FoodTruck[]

    const tonightTruck = trucks.find((truck) => foodTruckShowsOnDate(truck, today))
    if (tonightTruck) {
      const isPermanent = tonightTruck.permanent === true
      return {
        active: true,
        label:
          tonightTruck.name?.trim() ||
          (isPermanent ? 'Food available' : 'Food truck tonight'),
        detail: isPermanent ? null : 'Food truck',
      }
    }

    return {
      active: false,
      label: 'No food tonight',
      detail: null,
    }
  } catch (error) {
    console.error('Error resolving brewery tonight food:', error)
    return {
      active: false,
      label: 'No food tonight',
      detail: null,
    }
  }
}

/**
 * Get taplist for a brewery from tap_list table
 */
export async function getBreweryTaplist(breweryId: string): Promise<TaplistItem[]> {
  try {
    const { data, error } = await supabase
      .from('tap_list')
      .select('brewery_id, beer_name, description, abv, type, is_active, first_seen_at, last_seen_at')
      .eq('brewery_id', breweryId)
      .order('beer_name', { ascending: true })

    if (error) {
      console.error('Error fetching tap_list:', error)
      return []
    }

    if (!data) return []

    return data.map((row: any) => ({
      brewery_id: row.brewery_id,
      beer_name: row.beer_name ?? '',
      description: row.description ?? null,
      abv: row.abv ?? null,
      type: row.type ?? null,
      is_active: row.is_active ?? true,
      first_seen: row.first_seen_at ?? null,
      last_seen: row.last_seen_at ?? null
    })) as TaplistItem[]
  } catch (error) {
    console.error('Error fetching tap_list:', error)
    return []
  }
}

/**
 * Get proposed events for a brewery from proposed_events table
 */
export async function getProposedEventsByBreweryId(breweryId: string): Promise<ProposedEvent[]> {
  try {
    const client = getAdminReadClient()
    const { data, error } = await client
      .from('proposed_events')
      .select(
        'id, created_at, title, description, brewery_id, event_date, start_time, brewery_id2, brewery_id3, cost, end_time, featured, is_recurring, is_recurring_biweekly, is_recurring_monthly'
      )
      .or(`brewery_id.eq.${breweryId},brewery_id2.eq.${breweryId},brewery_id3.eq.${breweryId}`)
      .order('event_date', { ascending: true })

    if (error) {
      console.error('Error fetching proposed events:', error)
      return []
    }

    if (!data) return []

    return data
      .map((row: any) => ({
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
      }))
      .filter((event) => !event.event_date?.trim() || !isEventInPast(event.event_date)) as ProposedEvent[]
  } catch (error) {
    console.error('Error fetching proposed events:', error)
    return []
  }
}

/**
 * Get proposed beer releases for a brewery from proposed_beer_releases table.
 * Uses service role when available — this table blocks anon SELECT via RLS.
 */
export async function getProposedBeerReleasesByBreweryId(
  breweryId: string
): Promise<ProposedBeerRelease[]> {
  try {
    const client = getAdminReadClient()
    const { data, error } = await client
      .from('proposed_beer_releases')
      .select(
        'id, created_at, beer_name, description, brewery_id, "ABV", "Type", release_date, brewery_id2, brewery_id3'
      )
      .or(`brewery_id.eq.${breweryId},brewery_id2.eq.${breweryId},brewery_id3.eq.${breweryId}`)
      .order('release_date', { ascending: true })

    if (error) {
      console.error('Error fetching proposed beer releases:', error)
      return []
    }

    if (!data) return []

    // Admin inbox: show all proposals for this brewery (including past-dated).
    return data.map((row: any) => ({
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
    })) as ProposedBeerRelease[]
  } catch (error) {
    console.error('Error fetching proposed beer releases:', error)
    return []
  }
}

