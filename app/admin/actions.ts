'use server'

import { revalidatePath } from 'next/cache'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { ProposedEvent, ProposedBeerRelease, TaplistItem } from '@/types/supabase'
import {
  recordEventDeletedRedirects,
  recordEventRenamedRedirects,
  recordReleaseDeletedRedirects,
  recordReleaseRenamedRedirects,
  recordBreweryDeletedRedirects,
  recordBreweryRenamedRedirects,
} from '@/lib/slugRedirects'
import { generateBrewerySlug } from '@/lib/slug'
import { getEventsBaseId } from '@/lib/utils'

const ADMIN_PATH = '/admin'

function revalidateBreweriesEvents() {
  // Page only — layout revalidation was forcing a full /admin content graph reload
  // (~6 queries × every brewery) after each tiny mutation and saturating the pool.
  revalidatePath(ADMIN_PATH)
  revalidatePath(`${ADMIN_PATH}/[region]`, 'page')
}

/** Public listing + sitemap after event/release mutations (ISR detail paths too). */
function revalidatePublicEventReleasePaths(detailPaths: string[] = []) {
  revalidateBreweriesEvents()
  revalidatePath('/events')
  revalidatePath('/releases')
  revalidatePath('/sitemap.xml')
  // Cap detail revalidations after bulk deletes (occurrence URLs can number in the hundreds).
  for (const path of detailPaths.slice(0, 25)) {
    if (path) revalidatePath(path)
  }
}

type BrewerySlugFields = { name: string; location: string | null }

async function fetchBrewerySlugFields(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  breweryId: string
): Promise<BrewerySlugFields> {
  const { data } = await admin
    .from('breweries')
    .select('name, location')
    .eq('id', breweryId)
    .maybeSingle()
  return {
    name: (data?.name as string) || 'Unknown Brewery',
    location: (data?.location as string | null) ?? null,
  }
}

async function fetchEventForSlugRedirects(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  eventId: string
) {
  const { data, error } = await admin
    .from('events_base')
    .select(
      `
      id,
      title,
      event_date,
      is_recurring,
      is_recurring_biweekly,
      is_recurring_monthly,
      brewery_id,
      breweries ( name, location, "Region" )
    `
    )
    .eq('id', eventId)
    .maybeSingle()

  if (error || !data) return null

  const brewery = data.breweries as {
    name?: string
    location?: string | null
    Region?: string | null
  } | null
  return {
    id: String(data.id),
    title: String(data.title ?? ''),
    event_date: String(data.event_date ?? ''),
    is_recurring: Boolean(data.is_recurring),
    is_recurring_biweekly: Boolean(data.is_recurring_biweekly),
    is_recurring_monthly: Boolean(data.is_recurring_monthly),
    breweryName: brewery?.name || 'Unknown Brewery',
    location: brewery?.location ?? null,
    Region: brewery?.Region ?? null,
  }
}

async function fetchReleaseForSlugRedirects(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  releaseId: string
) {
  const { data, error } = await admin
    .from('beer_releases_base')
    .select(
      `
      id,
      beer_name,
      "Type",
      brewery_id,
      breweries!beer_releases_brewery_id_fkey ( name, location, "Region" )
    `
    )
    .eq('id', releaseId)
    .maybeSingle()

  if (error || !data) return null

  const brewery = data.breweries as {
    name?: string
    location?: string | null
    Region?: string | null
  } | null
  return {
    id: String(data.id),
    beer_name: String(data.beer_name ?? ''),
    Type: (data.Type as string | null) ?? null,
    breweryName: brewery?.name || 'Unknown Brewery',
    location: brewery?.location ?? null,
    Region: brewery?.Region ?? null,
  }
}

/** Expanded recurring rows use synthetic ids `{uuid}-{YYYY-MM-DD}`; DB expects the base UUID. */
function normalizeEventsBaseId(raw: string): string {
  return getEventsBaseId(raw)
}

function getAdmin() {
  const admin = getSupabaseAdmin()
  if (!admin) {
    return { admin: null, error: 'Server not configured for mutations. Add service_role (or SUPABASE_SERVICE_ROLE_KEY) to your environment with the Supabase service_role key (Dashboard → Settings → API).' }
  }
  return { admin, error: null }
}

export async function rejectProposedEvent(id: number) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const { error } = await admin!
    .from('proposed_events')
    .delete()
    .eq('id', id)

  if (error) {
    console.error('Error rejecting proposed event:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export async function rejectProposedEvents(ids: number[]) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const uniqueIds = [...new Set(ids.filter((id) => Number.isFinite(id)))]
  if (uniqueIds.length === 0) return { ok: false, error: 'No proposed events to delete' }

  const { error } = await admin!
    .from('proposed_events')
    .delete()
    .in('id', uniqueIds)

  if (error) {
    console.error('Error rejecting proposed events:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export async function acceptProposedEvent(proposed: ProposedEvent) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  if (!proposed.brewery_id) {
    return { ok: false, error: 'Proposed event is missing brewery_id' }
  }
  // If events_base is a view, change to the underlying table name (e.g. 'events')
  const { error: insertError } = await admin!
    .from('events_base')
    .insert({
      title: proposed.title ?? '',
      brewery_id: proposed.brewery_id,
      event_date: proposed.event_date ?? '',
      start_time: proposed.start_time,
      end_time: proposed.end_time,
      cost: proposed.cost,
      is_recurring: proposed.is_recurring ?? false,
      is_recurring_biweekly: proposed.is_recurring_biweekly ?? false,
      is_recurring_monthly: proposed.is_recurring_monthly ?? false,
      description: proposed.description,
      featured: proposed.featured ?? false,
    })

  if (insertError) {
    console.error('Error accepting proposed event (insert):', insertError)
    return { ok: false, error: insertError.message }
  }

  const { error: deleteError } = await admin!
    .from('proposed_events')
    .delete()
    .eq('id', proposed.id)

  if (deleteError) {
    console.error('Error accepting proposed event (delete from proposed):', deleteError)
    return { ok: false, error: deleteError.message }
  }

  revalidateBreweriesEvents()
  return { ok: true }
}

export type UpdateProposedEventPayload = {
  title: string | null
  description: string | null
  event_date: string | null
  start_time: string | null
  end_time: string | null
  cost: number | null
  featured: boolean | null
  is_recurring: boolean | null
  is_recurring_biweekly: boolean | null
  is_recurring_monthly: boolean | null
  brewery_id: string | null
  brewery_id2: string | null
  brewery_id3: string | null
}

export async function updateProposedEvent(id: number, data: UpdateProposedEventPayload) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const { error } = await admin!
    .from('proposed_events')
    .update({
      title: data.title,
      description: data.description,
      event_date: data.event_date,
      start_time: data.start_time,
      end_time: data.end_time,
      cost: data.cost,
      featured: data.featured,
      is_recurring: data.is_recurring,
      is_recurring_biweekly: data.is_recurring_biweekly,
      is_recurring_monthly: data.is_recurring_monthly,
      brewery_id: data.brewery_id,
      brewery_id2: data.brewery_id2,
      brewery_id3: data.brewery_id3,
    })
    .eq('id', id)

  if (error) {
    console.error('Error updating proposed event:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export async function rejectProposedBeerRelease(id: number) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const { error } = await admin!.from('proposed_beer_releases').delete().eq('id', id)

  if (error) {
    console.error('Error rejecting proposed beer release:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export async function rejectProposedBeerReleases(ids: number[]) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const uniqueIds = [...new Set(ids.filter((id) => Number.isFinite(id)))]
  if (uniqueIds.length === 0) return { ok: false, error: 'No proposed beer releases to delete' }

  const { error } = await admin!
    .from('proposed_beer_releases')
    .delete()
    .in('id', uniqueIds)

  if (error) {
    console.error('Error rejecting proposed beer releases:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export async function acceptProposedBeerRelease(proposed: ProposedBeerRelease) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  if (!proposed.brewery_id) {
    return { ok: false, error: 'Proposed beer release is missing brewery_id' }
  }
  if (!proposed.beer_name?.trim()) {
    return { ok: false, error: 'Proposed beer release is missing beer_name' }
  }

  const { error: insertError } = await admin!.from('beer_releases_base').insert({
    beer_name: proposed.beer_name.trim(),
    description: proposed.description,
    brewery_id: proposed.brewery_id,
    ABV: proposed.ABV,
    Type: proposed.Type,
    release_date: proposed.release_date,
    brewery_id2: proposed.brewery_id2,
    brewery_id3: proposed.brewery_id3,
  })

  if (insertError) {
    console.error('Error accepting proposed beer release (insert):', insertError)
    return { ok: false, error: insertError.message }
  }

  const { error: deleteError } = await admin!
    .from('proposed_beer_releases')
    .delete()
    .eq('id', proposed.id)

  if (deleteError) {
    console.error('Error accepting proposed beer release (delete from proposed):', deleteError)
    return { ok: false, error: deleteError.message }
  }

  revalidateBreweriesEvents()
  revalidatePath('/releases')
  return { ok: true }
}

export type UpdateProposedBeerReleasePayload = {
  beer_name: string | null
  description: string | null
  brewery_id: string | null
  ABV: string | null
  Type: string | null
  release_date: string | null
  brewery_id2: string | null
  brewery_id3: string | null
}

export async function updateProposedBeerRelease(
  id: number,
  data: UpdateProposedBeerReleasePayload
) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const { error } = await admin!
    .from('proposed_beer_releases')
    .update({
      beer_name: data.beer_name,
      description: data.description,
      brewery_id: data.brewery_id,
      ABV: data.ABV,
      Type: data.Type,
      release_date: data.release_date,
      brewery_id2: data.brewery_id2,
      brewery_id3: data.brewery_id3,
    })
    .eq('id', id)

  if (error) {
    console.error('Error updating proposed beer release:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export type UpdateEventPayload = {
  title: string
  description: string | null
  event_date: string
  start_time: string | null
  end_time: string | null
  cost: number | null
  featured: boolean
  is_recurring: boolean
  is_recurring_biweekly: boolean
  is_recurring_monthly: boolean
}

export async function createEventInEventsBase(breweryId: string, data: UpdateEventPayload) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const { error } = await admin!
    .from('events_base')
    .insert({
      title: data.title,
      brewery_id: breweryId,
      event_date: data.event_date,
      start_time: data.start_time,
      end_time: data.end_time,
      cost: data.cost,
      is_recurring: data.is_recurring,
      is_recurring_biweekly: data.is_recurring_biweekly,
      is_recurring_monthly: data.is_recurring_monthly,
      description: data.description,
      featured: data.featured,
    })

  if (error) {
    console.error('Error creating event:', error)
    return { ok: false, error: error.message }
  }
  revalidatePublicEventReleasePaths()
  return { ok: true }
}

export async function updateEventInEventsBase(eventId: string, data: UpdateEventPayload) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const id = normalizeEventsBaseId(eventId)

  const before = await fetchEventForSlugRedirects(admin!, id)

  const { error } = await admin!
    .from('events_base')
    .update({
      title: data.title,
      description: data.description,
      event_date: data.event_date,
      start_time: data.start_time,
      end_time: data.end_time,
      cost: data.cost,
      featured: data.featured,
      is_recurring: data.is_recurring,
      is_recurring_biweekly: data.is_recurring_biweekly,
      is_recurring_monthly: data.is_recurring_monthly,
    })
    .eq('id', id)

  if (error) {
    console.error('Error updating event:', error)
    return { ok: false, error: error.message }
  }

  const redirectedPaths: string[] = []
  if (before) {
    const after = {
      ...before,
      title: data.title,
      event_date: data.event_date,
      is_recurring: data.is_recurring,
      is_recurring_biweekly: data.is_recurring_biweekly,
      is_recurring_monthly: data.is_recurring_monthly,
    }
    const recorded = await recordEventRenamedRedirects(admin!, before, after)
    redirectedPaths.push(...recorded.paths)
  }

  revalidatePublicEventReleasePaths(redirectedPaths)
  return { ok: true }
}

export async function deleteEventFromEventsBase(eventId: string) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const id = normalizeEventsBaseId(eventId)

  const before = await fetchEventForSlugRedirects(admin!, id)
  const redirectedPaths: string[] = []
  if (before) {
    const recorded = await recordEventDeletedRedirects(admin!, before)
    redirectedPaths.push(...recorded.paths)
  }

  const { error } = await admin!
    .from('events_base')
    .delete()
    .eq('id', id)

  if (error) {
    console.error('Error deleting event:', error)
    return { ok: false, error: error.message }
  }
  revalidatePublicEventReleasePaths(redirectedPaths)
  return { ok: true }
}

export async function deleteEventsFromEventsBase(eventIds: string[]) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const uniqueIds = [
    ...new Set(eventIds.map((id) => normalizeEventsBaseId(id)).filter((id) => id.length > 0)),
  ]
  if (uniqueIds.length === 0) return { ok: false, error: 'No events to delete' }

  const redirectedPaths: string[] = []
  for (const id of uniqueIds) {
    const before = await fetchEventForSlugRedirects(admin!, id)
    if (!before) continue
    const recorded = await recordEventDeletedRedirects(admin!, before)
    redirectedPaths.push(...recorded.paths)
  }

  const { error } = await admin!.from('events_base').delete().in('id', uniqueIds)

  if (error) {
    console.error('Error deleting events:', error)
    return { ok: false, error: error.message }
  }
  revalidatePublicEventReleasePaths(redirectedPaths)
  return { ok: true }
}

export type UpdateBeerReleasePayload = {
  beer_name: string
  ABV: string | null
  Type: string | null
  description: string | null
  brewery_id: string
  brewery_id2: string | null
  brewery_id3: string | null
  release_date: string | null
}

export async function createBeerReleaseInBase(data: UpdateBeerReleasePayload) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const { error } = await admin!
    .from('beer_releases_base')
    .insert({
      beer_name: data.beer_name,
      ABV: data.ABV,
      Type: data.Type,
      description: data.description,
      brewery_id: data.brewery_id,
      brewery_id2: data.brewery_id2,
      brewery_id3: data.brewery_id3,
      release_date: data.release_date,
    })

  if (error) {
    console.error('Error creating beer release:', error)
    return { ok: false, error: error.message }
  }
  revalidatePublicEventReleasePaths()
  return { ok: true }
}

export async function updateBeerReleaseInBase(releaseId: string, data: UpdateBeerReleasePayload) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }

  const before = await fetchReleaseForSlugRedirects(admin!, releaseId)
  const brewery = await fetchBrewerySlugFields(admin!, data.brewery_id)

  const { error } = await admin!
    .from('beer_releases_base')
    .update({
      beer_name: data.beer_name,
      ABV: data.ABV,
      Type: data.Type,
      description: data.description,
      brewery_id: data.brewery_id,
      brewery_id2: data.brewery_id2,
      brewery_id3: data.brewery_id3,
      release_date: data.release_date,
    })
    .eq('id', releaseId)

  if (error) {
    console.error('Error updating beer release:', error)
    return { ok: false, error: error.message }
  }

  const redirectedPaths: string[] = []
  if (before) {
    const after = {
      id: before.id,
      beer_name: data.beer_name,
      Type: data.Type,
      breweryName: brewery.name,
      location: brewery.location,
    }
    const recorded = await recordReleaseRenamedRedirects(admin!, before, after)
    redirectedPaths.push(...recorded.paths)
  }

  revalidatePublicEventReleasePaths(redirectedPaths)
  return { ok: true }
}

export type UpdateFoodTruckPayload = {
  name: string | null
  brewery_id: string | null
  date: string | null
  permanent: boolean | null
  closed: number[] | null
}

export async function createFoodTruck(data: UpdateFoodTruckPayload) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  if (!data.brewery_id?.trim()) return { ok: false, error: 'Brewery id is required' }
  if (!data.name?.trim()) return { ok: false, error: 'Name is required' }
  if (data.permanent !== true && !data.date?.trim()) {
    return { ok: false, error: 'Date is required for one-day food trucks' }
  }

  const { error } = await admin!.from('food_trucks').insert({
    name: data.name.trim(),
    brewery_id: data.brewery_id.trim(),
    date: data.permanent === true ? null : data.date,
    permanent: data.permanent === true,
    closed: data.permanent === true ? data.closed : null,
  })

  if (error) {
    console.error('Error creating food truck:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export async function updateFoodTruck(foodTruckId: number, data: UpdateFoodTruckPayload) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const { error } = await admin!
    .from('food_trucks')
    .update({
      name: data.name,
      brewery_id: data.brewery_id,
      date: data.date,
      permanent: data.permanent,
      closed: data.closed,
    })
    .eq('id', foodTruckId)

  if (error) {
    console.error('Error updating food truck:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export async function deleteFoodTruck(foodTruckId: number) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const { error } = await admin!.from('food_trucks').delete().eq('id', foodTruckId)

  if (error) {
    console.error('Error deleting food truck:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export async function deleteFoodTrucks(foodTruckIds: number[]) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const uniqueIds = [...new Set(foodTruckIds.filter((id) => Number.isFinite(id)))]
  if (uniqueIds.length === 0) return { ok: false, error: 'No food trucks to delete' }

  const { error } = await admin!.from('food_trucks').delete().in('id', uniqueIds)

  if (error) {
    console.error('Error deleting food trucks:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export type UpdateHappyHourDealPayload = {
  brewery_id: string
  /** Calendar date YYYY-MM-DD — primary schedule field. */
  deal_date: string
  /** Derived from deal_date for legacy day_of_week column compatibility. */
  day_of_week: string
  time_start: number | null
  time_end: number | null
  title: string
  description: string | null
}

export async function createHappyHourDeal(data: UpdateHappyHourDealPayload) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const { error } = await admin!.from('happy_hour_deals').insert({
    brewery_id: data.brewery_id,
    deal_date: data.deal_date,
    day_of_week: data.day_of_week,
    time_start: data.time_start,
    time_end: data.time_end,
    title: data.title,
    description: data.description,
  })

  if (error) {
    console.error('Error creating happy hour deal:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export async function updateHappyHourDeal(dealId: string, data: UpdateHappyHourDealPayload) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const { error } = await admin!
    .from('happy_hour_deals')
    .update({
      brewery_id: data.brewery_id,
      deal_date: data.deal_date,
      day_of_week: data.day_of_week,
      time_start: data.time_start,
      time_end: data.time_end,
      title: data.title,
      description: data.description,
    })
    .eq('id', dealId)

  if (error) {
    console.error('Error updating happy hour deal:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export async function deleteHappyHourDeal(dealId: string) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const { error } = await admin!.from('happy_hour_deals').delete().eq('id', dealId)

  if (error) {
    console.error('Error deleting happy hour deal:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export async function deleteHappyHourDeals(dealIds: string[]) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const uniqueIds = [...new Set(dealIds.map((id) => id.trim()).filter(Boolean))]
  if (uniqueIds.length === 0) return { ok: false, error: 'No happy hour deals to delete' }

  const { error } = await admin!.from('happy_hour_deals').delete().in('id', uniqueIds)

  if (error) {
    console.error('Error deleting happy hour deals:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

export async function deleteBeerReleaseFromBase(releaseId: string) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }

  const before = await fetchReleaseForSlugRedirects(admin!, releaseId)
  const redirectedPaths: string[] = []
  if (before) {
    const recorded = await recordReleaseDeletedRedirects(admin!, before)
    redirectedPaths.push(...recorded.paths)
  }

  const { error } = await admin!.from('beer_releases_base').delete().eq('id', releaseId)

  if (error) {
    console.error('Error deleting beer release:', error)
    return { ok: false, error: error.message }
  }
  revalidatePublicEventReleasePaths(redirectedPaths)
  return { ok: true }
}

export async function deleteBeerReleasesFromBase(releaseIds: string[]) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const uniqueIds = [...new Set(releaseIds.map((id) => id.trim()).filter(Boolean))]
  if (uniqueIds.length === 0) return { ok: false, error: 'No beer releases to delete' }

  const redirectedPaths: string[] = []
  for (const id of uniqueIds) {
    const before = await fetchReleaseForSlugRedirects(admin!, id)
    if (!before) continue
    const recorded = await recordReleaseDeletedRedirects(admin!, before)
    redirectedPaths.push(...recorded.paths)
  }

  const { error } = await admin!.from('beer_releases_base').delete().in('id', uniqueIds)

  if (error) {
    console.error('Error deleting beer releases:', error)
    return { ok: false, error: error.message }
  }
  revalidatePublicEventReleasePaths(redirectedPaths)
  return { ok: true }
}

export async function addTaplistItemToReleases(item: TaplistItem) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const { error } = await admin!
    .from('beer_releases_base')
    .insert({
      beer_name: item.beer_name,
      ABV: item.abv,
      Type: item.type,
      description: item.description,
      brewery_id: item.brewery_id,
      brewery_id2: null,
      brewery_id3: null,
      release_date: item.first_seen ?? null,
    })

  if (error) {
    console.error('Error adding taplist item to releases:', error)
    return { ok: false, error: error.message }
  }
  revalidateBreweriesEvents()
  return { ok: true }
}

const BREWERY_IMAGES_BUCKET = 'brewery-images'
const TAP_IMAGES_BUCKET = 'Tap Images'

function formText(formData: FormData, key: string): string {
  return String(formData.get(key) ?? '').trim()
}

function formBool(formData: FormData, key: string): boolean {
  const raw = formData.get(key)
  return raw === 'true' || raw === 'on' || raw === '1'
}

function formOptionalNumber(formData: FormData, key: string): number | null {
  const raw = formText(formData, key)
  if (!raw) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

function fileExt(file: File): string {
  const fromName = file.name.split('.').pop()?.toLowerCase()
  if (fromName && /^[a-z0-9]+$/.test(fromName)) return fromName === 'jpeg' ? 'jpg' : fromName
  if (file.type === 'image/png') return 'png'
  if (file.type === 'image/webp') return 'webp'
  if (file.type === 'image/gif') return 'gif'
  return 'jpg'
}

async function uploadBreweryImage(
  admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  bucket: string,
  breweryId: string,
  file: File,
  prefix: string
): Promise<{ publicUrl: string | null; error?: string }> {
  const ext = fileExt(file)
  const path = `${breweryId}/${prefix}-${Date.now()}.${ext}`
  const bytes = Buffer.from(await file.arrayBuffer())
  const { error } = await admin.storage.from(bucket).upload(path, bytes, {
    contentType: file.type || `image/${ext === 'jpg' ? 'jpeg' : ext}`,
    upsert: true,
  })
  if (error) {
    console.error(`Error uploading to ${bucket}:`, error)
    return { publicUrl: null, error: error.message }
  }
  const { data } = admin.storage.from(bucket).getPublicUrl(path)
  // brewery-images / Tap Images are private — public URLs 404. Persist a long-lived signed URL.
  const { data: signed, error: signError } = await admin.storage
    .from(bucket)
    .createSignedUrl(path, 60 * 60 * 24 * 365)
  if (signError || !signed?.signedUrl) {
    console.error(`Error signing uploaded ${bucket} object:`, signError)
    // Fall back to public URL shape (works if the bucket is later made public).
    return { publicUrl: data.publicUrl }
  }
  return { publicUrl: signed.signedUrl }
}

/**
 * Create a brewery row and optionally upload images to
 * `brewery-images` (image_url) and `Tap Images` (tap_image).
 * Expects multipart FormData from the admin BreweryFormModal.
 */
export async function createBrewery(formData: FormData) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false as const, error: configError }

  const name = formText(formData, 'name')
  const address = formText(formData, 'address')
  const phone = formText(formData, 'phone')
  const region = formText(formData, 'region')
  const location = formText(formData, 'location') || region || null
  const instagram = formText(formData, 'instagram') || null
  const website = formText(formData, 'website') || null

  if (!name) return { ok: false as const, error: 'Name is required' }
  if (!address) return { ok: false as const, error: 'Address is required' }
  if (!phone) return { ok: false as const, error: 'Phone is required' }
  if (!region) return { ok: false as const, error: 'Region is required' }

  const breweryId = crypto.randomUUID()
  let imageUrl: string | null = null
  let tapImage: string | null = null

  const breweryImage = formData.get('brewery_image')
  if (breweryImage instanceof File && breweryImage.size > 0) {
    const uploaded = await uploadBreweryImage(
      admin!,
      BREWERY_IMAGES_BUCKET,
      breweryId,
      breweryImage,
      'brewery'
    )
    if (uploaded.error) return { ok: false as const, error: `Brewery image: ${uploaded.error}` }
    imageUrl = uploaded.publicUrl
  }

  const tapImageFile = formData.get('tap_image')
  if (tapImageFile instanceof File && tapImageFile.size > 0) {
    const uploaded = await uploadBreweryImage(
      admin!,
      TAP_IMAGES_BUCKET,
      breweryId,
      tapImageFile,
      'tap'
    )
    if (uploaded.error) return { ok: false as const, error: `Tap image: ${uploaded.error}` }
    tapImage = uploaded.publicUrl
  }

  const { error } = await admin!.from('breweries').insert({
    id: breweryId,
    name,
    address,
    phone,
    description: '',
    is_pet_friendly: false,
    has_outdoor_seating: false,
    has_food_trucks: false,
    has_wifi: false,
    has_na_beer: false,
    image_url: imageUrl,
    tap_image: tapImage,
    latitude: formOptionalNumber(formData, 'latitude'),
    longitude: formOptionalNumber(formData, 'longitude'),
    location,
    Region: region,
    instagram,
    website,
  })

  if (error) {
    console.error('Error creating brewery:', error)
    return { ok: false as const, error: error.message }
  }

  revalidateBreweriesEvents()
  revalidatePath('/breweries')
  revalidatePath('/')
  return { ok: true as const, id: breweryId }
}

/**
 * Update an existing brewery. Optional image files replace image_url / tap_image.
 * FormData must include brewery_id.
 */
export async function updateBrewery(formData: FormData) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false as const, error: configError }

  const breweryId = formText(formData, 'brewery_id')
  const name = formText(formData, 'name')
  const address = formText(formData, 'address')
  const phone = formText(formData, 'phone')
  const region = formText(formData, 'region')
  const location = formText(formData, 'location') || region || null
  const instagram = formText(formData, 'instagram') || null
  const website = formText(formData, 'website') || null

  if (!breweryId) return { ok: false as const, error: 'Brewery id is required' }
  if (!name) return { ok: false as const, error: 'Name is required' }
  if (!address) return { ok: false as const, error: 'Address is required' }
  if (!phone) return { ok: false as const, error: 'Phone is required' }

  // Snapshot current name/location before update so we can detect slug changes
  const { data: beforeData } = await admin!
    .from('breweries')
    .select('name, location')
    .eq('id', breweryId)
    .maybeSingle()
  const beforeName = (beforeData?.name as string) || ''
  const beforeLocation = (beforeData?.location as string | null) ?? null

  // Description + amenity flags are no longer edited in admin UI; leave existing DB values.
  const patch: Record<string, unknown> = {
    name,
    address,
    phone,
    latitude: formOptionalNumber(formData, 'latitude'),
    longitude: formOptionalNumber(formData, 'longitude'),
    location,
    instagram,
    website,
  }
  if (region) patch.Region = region

  const breweryImage = formData.get('brewery_image')
  if (breweryImage instanceof File && breweryImage.size > 0) {
    const uploaded = await uploadBreweryImage(
      admin!,
      BREWERY_IMAGES_BUCKET,
      breweryId,
      breweryImage,
      'brewery'
    )
    if (uploaded.error) return { ok: false as const, error: `Brewery image: ${uploaded.error}` }
    patch.image_url = uploaded.publicUrl
  }

  const tapImageFile = formData.get('tap_image')
  if (tapImageFile instanceof File && tapImageFile.size > 0) {
    const uploaded = await uploadBreweryImage(
      admin!,
      TAP_IMAGES_BUCKET,
      breweryId,
      tapImageFile,
      'tap'
    )
    if (uploaded.error) return { ok: false as const, error: `Tap image: ${uploaded.error}` }
    patch.tap_image = uploaded.publicUrl
  }

  const { error } = await admin!.from('breweries').update(patch).eq('id', breweryId)
  if (error) {
    console.error('Error updating brewery:', error)
    return { ok: false as const, error: error.message }
  }

  // If name or location changed, write a redirect from old brewery slug → new
  const afterName = name
  const afterLocation = location
  const oldSlug = generateBrewerySlug(beforeName, beforeLocation, breweryId)
  const newSlug = generateBrewerySlug(afterName, afterLocation, breweryId)
  if (oldSlug !== newSlug) {
    await recordBreweryRenamedRedirects(
      admin!,
      { id: breweryId, name: beforeName, location: beforeLocation },
      { id: breweryId, name: afterName, location: afterLocation }
    )
  }

  revalidateBreweriesEvents()
  revalidatePath('/breweries')
  revalidatePath('/')
  return { ok: true as const }
}

export type BreweryHoursPayload = {
  monday_open: string | null
  monday_close: string | null
  tuesday_open: string | null
  tuesday_close: string | null
  wednesday_open: string | null
  wednesday_close: string | null
  thursday_open: string | null
  thursday_close: string | null
  friday_open: string | null
  friday_close: string | null
  saturday_open: string | null
  saturday_close: string | null
  sunday_open: string | null
  sunday_close: string | null
}

function normalizeTimeValue(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null
  const t = raw.trim()
  // Accept HH:MM or HH:MM:SS from <input type="time"> / Postgres
  const m = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/)
  if (!m) return null
  const hh = String(Math.min(23, Number(m[1]))).padStart(2, '0')
  const mm = String(Math.min(59, Number(m[2]))).padStart(2, '0')
  const ss = m[3] ? String(Math.min(59, Number(m[3]))).padStart(2, '0') : '00'
  return `${hh}:${mm}:${ss}`
}

/** Insert or update brewery_hours for a brewery. */
export async function upsertBreweryHours(breweryId: string, hours: BreweryHoursPayload) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false as const, error: configError }
  if (!breweryId.trim()) return { ok: false as const, error: 'Brewery id is required' }

  const row = {
    brewery_id: breweryId,
    monday_open: normalizeTimeValue(hours.monday_open),
    monday_close: normalizeTimeValue(hours.monday_close),
    tuesday_open: normalizeTimeValue(hours.tuesday_open),
    tuesday_close: normalizeTimeValue(hours.tuesday_close),
    wednesday_open: normalizeTimeValue(hours.wednesday_open),
    wednesday_close: normalizeTimeValue(hours.wednesday_close),
    thursday_open: normalizeTimeValue(hours.thursday_open),
    thursday_close: normalizeTimeValue(hours.thursday_close),
    friday_open: normalizeTimeValue(hours.friday_open),
    friday_close: normalizeTimeValue(hours.friday_close),
    saturday_open: normalizeTimeValue(hours.saturday_open),
    saturday_close: normalizeTimeValue(hours.saturday_close),
    sunday_open: normalizeTimeValue(hours.sunday_open),
    sunday_close: normalizeTimeValue(hours.sunday_close),
  }

  // Delete all existing rows first (handles duplicates from prior syncs)
  const { error: deleteErr } = await admin!
    .from('brewery_hours')
    .delete()
    .eq('brewery_id', breweryId)

  if (deleteErr) {
    console.error('Error deleting brewery hours:', deleteErr)
    return { ok: false as const, error: deleteErr.message }
  }

  const { error: insertErr } = await admin!.from('brewery_hours').insert(row)
  if (insertErr) {
    console.error('Error inserting brewery hours:', insertErr)
    return { ok: false as const, error: insertErr.message }
  }

  revalidateBreweriesEvents()
  revalidatePath('/breweries')
  return { ok: true as const }
}

/**
 * Delete a brewery and all related content.
 *
 * Deletion order (child tables first, to satisfy FK constraints):
 *   1. brewery_hours          — no cascade defined
 *   2. events_base            — no cascade defined (brewery_id NOT NULL)
 *   3. proposed_events        — no cascade defined (brewery_id NOT NULL)
 *   4. beer_releases_base     — no cascade defined (brewery_id NOT NULL)
 *   5. food_trucks            — no cascade defined
 *   6. profile_staff_breweries — many-to-many join; cascade unclear
 *   7. profiles.staff_brewery_id — nullify staff link
 *   8. breweries              — Postgres CASCADE handles the rest:
 *                                push_notification_requests, brewery_admin_branding,
 *                                happy_hour_deals, social_posts.owner_brewery_id (SET NULL),
 *                                proposed_beer_releases (SET NULL)
 */
export async function deleteBrewery(breweryId: string) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false as const, error: configError }
  if (!breweryId?.trim()) return { ok: false as const, error: 'Brewery id is required' }

  // 0. Snapshot brewery + all public content for tombstoning before any deletes
  const [brewerySnap, eventsSnap, releasesSnap] = await Promise.all([
    admin!.from('breweries').select('name, location, Region').eq('id', breweryId).maybeSingle(),
    admin!.from('events_base')
      .select('id, title, event_date, is_recurring, is_recurring_biweekly, is_recurring_monthly')
      .eq('brewery_id', breweryId),
    admin!.from('beer_releases_base')
      .select('id, beer_name, Type')
      .eq('brewery_id', breweryId),
  ])

  const breweryName = (brewerySnap.data?.name as string) || 'Unknown Brewery'
  const breweryLocation = (brewerySnap.data?.location as string | null) ?? null
  const breweryRegion = (brewerySnap.data?.Region as string | null) ?? null

  // Write tombstones for brewery slug, events, and releases in parallel
  await Promise.all([
    recordBreweryDeletedRedirects(admin!, { id: breweryId, name: breweryName, location: breweryLocation }),
    ...(eventsSnap.data ?? []).map((e) =>
      recordEventDeletedRedirects(admin!, {
        id: e.id,
        title: e.title,
        event_date: e.event_date,
        is_recurring: e.is_recurring,
        is_recurring_biweekly: e.is_recurring_biweekly,
        is_recurring_monthly: e.is_recurring_monthly,
        breweryName,
        location: breweryLocation,
        Region: breweryRegion,
      })
    ),
    ...(releasesSnap.data ?? []).map((r) =>
      recordReleaseDeletedRedirects(admin!, {
        id: r.id,
        beer_name: r.beer_name,
        Type: r.Type,
        breweryName,
        location: breweryLocation,
        Region: breweryRegion,
      })
    ),
  ])

  // 1. brewery_hours
  const { error: hoursErr } = await admin!
    .from('brewery_hours')
    .delete()
    .eq('brewery_id', breweryId)
  if (hoursErr) return { ok: false as const, error: `brewery_hours: ${hoursErr.message}` }

  // 2. events_base
  const { error: eventsErr } = await admin!
    .from('events_base')
    .delete()
    .eq('brewery_id', breweryId)
  if (eventsErr) return { ok: false as const, error: `events_base: ${eventsErr.message}` }

  // 3. proposed_events
  const { error: proposedEventsErr } = await admin!
    .from('proposed_events')
    .delete()
    .eq('brewery_id', breweryId)
  if (proposedEventsErr) return { ok: false as const, error: `proposed_events: ${proposedEventsErr.message}` }

  // 4. beer_releases_base (primary brewery only; brewery_id2/3 are nullable and left intact)
  const { error: releasesErr } = await admin!
    .from('beer_releases_base')
    .delete()
    .eq('brewery_id', breweryId)
  if (releasesErr) return { ok: false as const, error: `beer_releases_base: ${releasesErr.message}` }

  // 5. food_trucks
  const { error: foodTrucksErr } = await admin!
    .from('food_trucks')
    .delete()
    .eq('brewery_id', breweryId)
  if (foodTrucksErr) return { ok: false as const, error: `food_trucks: ${foodTrucksErr.message}` }

  // 6. profile_staff_breweries (many-to-many)
  const { error: staffBreweriesErr } = await admin!
    .from('profile_staff_breweries')
    .delete()
    .eq('brewery_id', breweryId)
  if (staffBreweriesErr) return { ok: false as const, error: `profile_staff_breweries: ${staffBreweriesErr.message}` }

  // 7. Nullify staff_brewery_id on profiles that point to this brewery
  const { error: profilesErr } = await admin!
    .from('profiles')
    .update({ staff_brewery_id: null })
    .eq('staff_brewery_id', breweryId)
  if (profilesErr) return { ok: false as const, error: `profiles: ${profilesErr.message}` }

  // 8. Delete the brewery (Postgres CASCADE handles the rest) (Postgres CASCADE handles push_notification_requests,
  //    brewery_admin_branding, happy_hour_deals; SET NULL handles social_posts,
  //    proposed_beer_releases)
  const { error: breweryErr } = await admin!
    .from('breweries')
    .delete()
    .eq('id', breweryId)
  if (breweryErr) return { ok: false as const, error: `breweries: ${breweryErr.message}` }

  revalidateBreweriesEvents()
  revalidatePath('/breweries')
  revalidatePath('/')
  return { ok: true as const }
}

const DEFAULT_PUSH_FUNCTION_NAME = 'Announcements'

export type SendPushNotificationPayload = {
  title: string
  body: string
  /** Edge function slug under /functions/v1/. Defaults to Announcements. */
  functionName?: string
}

export type SendPushNotificationResult = {
  ok: boolean
  error?: string
  debug: {
    requestUrl: string
    requestMethod: string
    requestPayload: {
      title: string
      body: string
    }
    startedAt: string
    durationMs: number
    httpStatus: number | null
    responseOk: boolean | null
    responseHeaders: Record<string, string>
    responseBodyText: string | null
    responseJson: unknown | null
    activeDeviceTokenCount: number | null
  }
}

/**
 * Invoke the Supabase edge function that fans out Expo push notifications
 * to active device_tokens. Uses the anon key as Bearer (and apikey) auth.
 */
export async function sendAdminPushNotification(
  payload: SendPushNotificationPayload
): Promise<SendPushNotificationResult> {
  const title = payload.title?.trim() ?? ''
  const body = payload.body?.trim() ?? ''
  const functionName = (payload.functionName?.trim() || DEFAULT_PUSH_FUNCTION_NAME).replace(
    /^\/+|\/+$/g,
    ''
  )

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '')
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  const startedAt = new Date().toISOString()
  const startedMs = Date.now()

  const baseDebug = {
    requestUrl: supabaseUrl ? `${supabaseUrl}/functions/v1/${functionName}` : '',
    requestMethod: 'POST',
    requestPayload: {
      title,
      body,
    },
    startedAt,
    durationMs: 0,
    httpStatus: null as number | null,
    responseOk: null as boolean | null,
    responseHeaders: {} as Record<string, string>,
    responseBodyText: null as string | null,
    responseJson: null as unknown | null,
    activeDeviceTokenCount: null as number | null,
  }

  if (!title) {
    return { ok: false, error: 'Title is required', debug: { ...baseDebug, durationMs: 0 } }
  }
  if (!body) {
    return { ok: false, error: 'Body is required', debug: { ...baseDebug, durationMs: 0 } }
  }
  if (!supabaseUrl || !anonKey) {
    return {
      ok: false,
      error: 'Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY',
      debug: { ...baseDebug, durationMs: Date.now() - startedMs },
    }
  }

  // Best-effort preview count for the debug panel (service role when available).
  try {
    const admin = getSupabaseAdmin()
    if (admin) {
      const { count } = await admin
        .from('device_tokens')
        .select('device_token', { count: 'exact', head: true })
        .eq('is_active', true)
      baseDebug.activeDeviceTokenCount = count ?? null
    }
  } catch {
    // ignore — push still proceeds
  }

  const requestUrl = `${supabaseUrl}/functions/v1/${functionName}`
  const requestBody = JSON.stringify(baseDebug.requestPayload)

  try {
    const response = await fetch(requestUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${anonKey}`,
        apikey: anonKey,
      },
      body: requestBody,
    })

    const responseBodyText = await response.text()
    let responseJson: unknown = null
    try {
      responseJson = responseBodyText ? JSON.parse(responseBodyText) : null
    } catch {
      responseJson = null
    }

    const responseHeaders: Record<string, string> = {}
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value
    })

    const debug = {
      ...baseDebug,
      requestUrl,
      durationMs: Date.now() - startedMs,
      httpStatus: response.status,
      responseOk: response.ok,
      responseHeaders,
      responseBodyText,
      responseJson,
    }

    if (!response.ok) {
      let message = `Edge function returned ${response.status}`
      if (
        responseJson &&
        typeof responseJson === 'object' &&
        responseJson !== null &&
        'error' in responseJson &&
        typeof (responseJson as { error: unknown }).error === 'string'
      ) {
        message = (responseJson as { error: string }).error
      } else if (responseBodyText.trim()) {
        message = responseBodyText
      }
      return { ok: false, error: message, debug }
    }

    return { ok: true, debug }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to call push edge function',
      debug: {
        ...baseDebug,
        requestUrl,
        durationMs: Date.now() - startedMs,
      },
    }
  }
}

export type ClearCouponTapTrackerTestDataResult = {
  ok: boolean
  error?: string
  deleted?: {
    visitClaims: number
    redeemSessions: number
    guestClaims: number
    userCoupons: number
    pourContestRuns: number
    enrollments: number
  }
}

export async function deleteUserCoupon(couponId: string) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const id = couponId.trim()
  if (!id) return { ok: false, error: 'Missing coupon id' }

  const { error } = await admin!.from('user_coupons').delete().eq('id', id)
  if (error) {
    console.error('Error deleting user_coupon:', error)
    return { ok: false, error: error.message }
  }
  revalidatePath(ADMIN_PATH, 'layout')
  return { ok: true }
}

/** Delete every coupon award/redemption for a profile. */
export async function deleteUserCouponsByUserId(userId: string) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const id = userId.trim()
  if (!id) return { ok: false, error: 'Missing user id' }

  const { error, count } = await admin!
    .from('user_coupons')
    .delete({ count: 'exact' })
    .eq('user_id', id)
  if (error) {
    console.error('Error deleting user_coupons for user:', error)
    return { ok: false, error: error.message }
  }
  revalidatePath(ADMIN_PATH, 'layout')
  return { ok: true, deleted: count ?? 0 }
}

export async function deletePourContestRun(runId: string) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const id = runId.trim()
  if (!id) return { ok: false, error: 'Missing run id' }

  // Visit claims cascade on run delete; clear source_run_id via FK SET NULL.
  const { error } = await admin!.from('pour_contest_runs').delete().eq('id', id)
  if (error) {
    console.error('Error deleting pour_contest_run:', error)
    return { ok: false, error: error.message }
  }
  revalidatePath(ADMIN_PATH, 'layout')
  return { ok: true }
}

/** Delete all tap tracker runs + enrollments for a profile. */
export async function deleteUserTapTrackerByUserId(userId: string) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const id = userId.trim()
  if (!id) return { ok: false, error: 'Missing user id' }

  const { error: runsError, count: runsDeleted } = await admin!
    .from('pour_contest_runs')
    .delete({ count: 'exact' })
    .eq('user_id', id)
  if (runsError) {
    console.error('Error deleting pour_contest_runs for user:', runsError)
    return { ok: false, error: runsError.message }
  }

  const { error: enrollError, count: enrollmentsDeleted } = await admin!
    .from('user_pour_enrollments')
    .delete({ count: 'exact' })
    .eq('user_id', id)
  if (enrollError) {
    console.error('Error deleting user_pour_enrollments for user:', enrollError)
    return { ok: false, error: enrollError.message }
  }

  revalidatePath(ADMIN_PATH, 'layout')
  return {
    ok: true,
    deleted: {
      runs: runsDeleted ?? 0,
      enrollments: enrollmentsDeleted ?? 0,
    },
  }
}

export async function deleteUserPourEnrollment(enrollmentId: string) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }
  const id = enrollmentId.trim()
  if (!id) return { ok: false, error: 'Missing enrollment id' }

  // Runs reference enrollments with ON DELETE CASCADE.
  const { error } = await admin!.from('user_pour_enrollments').delete().eq('id', id)
  if (error) {
    console.error('Error deleting user_pour_enrollment:', error)
    return { ok: false, error: error.message }
  }
  revalidatePath(ADMIN_PATH, 'layout')
  return { ok: true }
}

/**
 * Wipe test usage data: coupon instances/redemptions + tap tracker runs/enrollments.
 * Does not delete coupon_offers or pour_contest_programs (catalog / brewery setup).
 */
export async function clearCouponAndTapTrackerTestData(): Promise<ClearCouponTapTrackerTestDataResult> {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false, error: configError }

  async function deleteAll(
    table: string
  ): Promise<{ count: number; error?: string }> {
    const { count, error } = await admin!
      .from(table)
      .delete({ count: 'exact' })
      .not('id', 'is', null)

    if (error) {
      console.error(`Error deleting ${table}:`, error)
      return { count: 0, error: error.message }
    }
    return { count: count ?? 0 }
  }

  // Child rows first, then coupons, then runs, then enrollments.
  // reward_coupon_id / source_run_id are ON DELETE SET NULL across the coupon↔run pair.
  const visitClaims = await deleteAll('pour_contest_visit_claims')
  if (visitClaims.error) return { ok: false, error: visitClaims.error }

  const redeemSessions = await deleteAll('coupon_redeem_sessions')
  if (redeemSessions.error) return { ok: false, error: redeemSessions.error }

  const guestClaims = await deleteAll('guest_coupon_claims')
  if (guestClaims.error) return { ok: false, error: guestClaims.error }

  const userCoupons = await deleteAll('user_coupons')
  if (userCoupons.error) return { ok: false, error: userCoupons.error }

  const pourContestRuns = await deleteAll('pour_contest_runs')
  if (pourContestRuns.error) return { ok: false, error: pourContestRuns.error }

  const enrollments = await deleteAll('user_pour_enrollments')
  if (enrollments.error) return { ok: false, error: enrollments.error }

  revalidatePath(ADMIN_PATH, 'layout')
  return {
    ok: true,
    deleted: {
      visitClaims: visitClaims.count,
      redeemSessions: redeemSessions.count,
      guestClaims: guestClaims.count,
      userCoupons: userCoupons.count,
      pourContestRuns: pourContestRuns.count,
      enrollments: enrollments.count,
    },
  }
}

/** List images in a brewery's `brewery-images/{breweryId}/` folder (signed URLs). */
export async function listBreweryFolderImages(breweryId: string) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false as const, error: configError, images: [] as { path: string; url: string }[] }
  if (!breweryId) return { ok: false as const, error: 'Missing brewery id', images: [] as { path: string; url: string }[] }

  const { data, error } = await admin!.storage.from(BREWERY_IMAGES_BUCKET).list(breweryId, {
    limit: 100,
    sortBy: { column: 'created_at', order: 'desc' },
  })
  if (error) {
    console.error('listBreweryFolderImages:', error)
    return { ok: false as const, error: error.message, images: [] as { path: string; url: string }[] }
  }

  const files = (data ?? []).filter(
    (f) => f.name && !f.name.startsWith('.') && /\.(jpe?g|png|gif|webp|avif)$/i.test(f.name)
  )
  const images: { path: string; url: string }[] = []
  for (const file of files) {
    const path = `${breweryId}/${file.name}`
    const { data: signed } = await admin!.storage
      .from(BREWERY_IMAGES_BUCKET)
      .createSignedUrl(path, 60 * 60 * 24 * 365)
    if (signed?.signedUrl) {
      images.push({ path, url: signed.signedUrl })
    }
  }
  return { ok: true as const, images }
}

/**
 * Upload a JPEG/PNG/WebP into `brewery-images/{breweryId}/` for a social featured slide.
 * Returns a long-lived signed URL suitable for `social_post_items.image_override_url`.
 */
export async function uploadBreweryImageForSocial(formData: FormData) {
  const { admin, error: configError } = getAdmin()
  if (configError) return { ok: false as const, error: configError }

  const breweryId = String(formData.get('brewery_id') ?? '').trim()
  const file = formData.get('file')
  if (!breweryId) return { ok: false as const, error: 'Missing brewery id' }
  if (!(file instanceof File) || file.size <= 0) {
    return { ok: false as const, error: 'No file selected' }
  }
  if (file.size > 6 * 1024 * 1024) {
    return { ok: false as const, error: 'Image must be under 6 MB' }
  }
  const type = (file.type || '').toLowerCase()
  const name = file.name.toLowerCase()
  const okType =
    type === 'image/jpeg' ||
    type === 'image/jpg' ||
    type === 'image/png' ||
    type === 'image/webp' ||
    /\.(jpe?g|png|webp)$/.test(name)
  if (!okType || type === 'image/avif' || type === 'image/gif' || /\.(avif|gif)$/.test(name)) {
    return {
      ok: false as const,
      error: 'Only JPEG, PNG, or WebP are supported (not AVIF or GIF)',
    }
  }

  const uploaded = await uploadBreweryImage(admin!, BREWERY_IMAGES_BUCKET, breweryId, file, 'social')
  if (uploaded.error || !uploaded.publicUrl) {
    return { ok: false as const, error: uploaded.error || 'Upload failed' }
  }
  return { ok: true as const, url: uploaded.publicUrl, path: `${breweryId}/social-…` }
}
