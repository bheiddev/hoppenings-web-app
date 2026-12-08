/**
 * Admin overview: brewery_visits by user, brewery, and day.
 */

import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { supabase } from '@/lib/supabase'
import { buildDailyChart, type DailyChartModel } from '@/lib/adminDailySeries'
import { Colors } from '@/lib/colors'
import {
  formatEventDateShort,
  getTodayMountainDateString,
  normalizeEventDateToMountainTime,
} from '@/lib/utils'

function getReadClient() {
  return getSupabaseAdmin() ?? supabase
}

export type BreweryVisitPersonRow = {
  userId: string
  displayName: string | null
  email: string | null
  totalVisits: number
  confirmedVisits: number
  uniqueBreweries: number
  breweryBreakdown: { breweryId: string; breweryName: string; count: number }[]
  lastVisitedAt: string | null
}

export type BreweryVisitDayRow = {
  ymd: string
  dateLabel: string
  totalVisits: number
  confirmedVisits: number
  uniqueUsers: number
  uniqueBreweries: number
}

export type BreweryVisitBreweryRow = {
  breweryId: string
  breweryName: string
  totalVisits: number
  confirmedVisits: number
  uniqueUsers: number
}

export type BreweryVisitRecentRow = {
  id: string
  userId: string
  displayName: string | null
  email: string | null
  breweryId: string
  breweryName: string
  visitedAt: string
  confirmed: boolean
  source: string | null
}

export type BreweryVisitsSummary = {
  totalVisits: number
  confirmedVisits: number
  uniqueUsers: number
  uniqueBreweries: number
  visitsToday: number
  confirmedToday: number
}

/** Compact rows for staff client-side location filtering. */
export type BreweryVisitFilterRow = {
  breweryId: string
  userId: string
  visitedAt: string
  confirmed: boolean
}

export type BreweryVisitsResult = {
  summary: BreweryVisitsSummary
  people: BreweryVisitPersonRow[]
  byDay: BreweryVisitDayRow[]
  byBrewery: BreweryVisitBreweryRow[]
  recent: BreweryVisitRecentRow[]
  /** Continuous last-90-day series for the admin line chart. */
  last90Days: DailyChartModel
  /** Present when scoped to staff brewery ids — used for All/location filtering. */
  filterRows?: BreweryVisitFilterRow[]
  error: string | null
}

const emptyLast90 = (confirmedOnly = false): DailyChartModel =>
  confirmedOnly
    ? buildDailyChart([
        { key: 'confirmed', label: 'Confirmed', color: Colors.success, counts: new Map() },
      ])
    : buildDailyChart([
        { key: 'visits', label: 'Visits', color: Colors.primary, counts: new Map() },
        { key: 'confirmed', label: 'Confirmed', color: Colors.success, counts: new Map() },
      ])

const emptySummary = (): BreweryVisitsSummary => ({
  totalVisits: 0,
  confirmedVisits: 0,
  uniqueUsers: 0,
  uniqueBreweries: 0,
  visitsToday: 0,
  confirmedToday: 0,
})

export function emptyBreweryVisitsResult(error: string | null = null): BreweryVisitsResult {
  return {
    summary: emptySummary(),
    people: [],
    byDay: [],
    byBrewery: [],
    recent: [],
    last90Days: emptyLast90(),
    filterRows: [],
    error,
  }
}

/** Rebuild overview slices from filter rows (staff location dropdown). */
export function sliceBreweryVisitsResult(
  result: BreweryVisitsResult,
  breweryId: string | 'all',
): Pick<
  BreweryVisitsResult,
  'summary' | 'people' | 'byDay' | 'recent' | 'last90Days'
> {
  // Only fall back when filter rows were never provided (platform admin).
  // An empty array means “no visits in scope” and should yield empty sliced stats.
  if (result.filterRows == null) {
    if (breweryId === 'all') {
      return {
        summary: result.summary,
        people: result.people,
        byDay: result.byDay,
        recent: result.recent,
        last90Days: result.last90Days,
      }
    }
    // Fallback without filter rows: use per-brewery aggregates for summary cards.
    const brewery = result.byBrewery.find((b) => b.breweryId === breweryId)
    const people = result.people
      .map((p) => {
        const breakdown = p.breweryBreakdown.filter((b) => b.breweryId === breweryId)
        const totalVisits = breakdown.reduce((sum, b) => sum + b.count, 0)
        if (totalVisits === 0) return null
        return {
          ...p,
          totalVisits,
          confirmedVisits: Math.min(p.confirmedVisits, totalVisits),
          uniqueBreweries: breakdown.length,
          breweryBreakdown: breakdown,
        }
      })
      .filter((p): p is BreweryVisitPersonRow => p != null)
      .sort((a, b) => b.totalVisits - a.totalVisits)
    const recent = result.recent.filter((r) => r.breweryId === breweryId)
    return {
      summary: {
        totalVisits: brewery?.totalVisits ?? 0,
        confirmedVisits: brewery?.confirmedVisits ?? 0,
        uniqueUsers: brewery?.uniqueUsers ?? people.length,
        uniqueBreweries: brewery ? 1 : 0,
        visitsToday: recent.filter((r) => {
          return normalizeEventDateToMountainTime(r.visitedAt) === getTodayMountainDateString()
        }).length,
        confirmedToday: recent.filter((r) => {
          return (
            r.confirmed &&
            normalizeEventDateToMountainTime(r.visitedAt) === getTodayMountainDateString()
          )
        }).length,
      },
      people,
      byDay: result.byDay,
      recent,
      last90Days: result.last90Days,
    }
  }

  const rows =
    breweryId === 'all'
      ? result.filterRows
      : result.filterRows.filter((r) => r.breweryId === breweryId)

  const today = getTodayMountainDateString()
  const profileByUser = new Map(
    result.people.map((p) => [
      p.userId,
      { displayName: p.displayName, email: p.email },
    ]),
  )

  const summary: BreweryVisitsSummary = {
    totalVisits: rows.length,
    confirmedVisits: rows.filter((r) => r.confirmed).length,
    uniqueUsers: new Set(rows.map((r) => r.userId).filter(Boolean)).size,
    uniqueBreweries: new Set(rows.map((r) => r.breweryId).filter(Boolean)).size,
    visitsToday: 0,
    confirmedToday: 0,
  }
  for (const r of rows) {
    const ymd = normalizeEventDateToMountainTime(r.visitedAt)
    if (ymd === today) {
      summary.visitsToday += 1
      if (r.confirmed) summary.confirmedToday += 1
    }
  }

  type PersonAgg = {
    userId: string
    totalVisits: number
    confirmedVisits: number
    lastVisitedAt: string | null
  }
  const peopleMap = new Map<string, PersonAgg>()
  type DayAgg = {
    ymd: string
    totalVisits: number
    confirmedVisits: number
    users: Set<string>
  }
  const dayMap = new Map<string, DayAgg>()

  for (const r of rows) {
    const ymd = normalizeEventDateToMountainTime(r.visitedAt)
    const person = peopleMap.get(r.userId) ?? {
      userId: r.userId,
      totalVisits: 0,
      confirmedVisits: 0,
      lastVisitedAt: null,
    }
    person.totalVisits += 1
    if (r.confirmed) person.confirmedVisits += 1
    if (!person.lastVisitedAt || r.visitedAt > person.lastVisitedAt) {
      person.lastVisitedAt = r.visitedAt
    }
    peopleMap.set(r.userId, person)

    const day = dayMap.get(ymd) ?? {
      ymd,
      totalVisits: 0,
      confirmedVisits: 0,
      users: new Set<string>(),
    }
    day.totalVisits += 1
    if (r.confirmed) day.confirmedVisits += 1
    if (r.userId) day.users.add(r.userId)
    dayMap.set(ymd, day)
  }

  const people: BreweryVisitPersonRow[] = Array.from(peopleMap.values())
    .map((p) => {
      const profile = profileByUser.get(p.userId)
      return {
        userId: p.userId,
        displayName: profile?.displayName ?? null,
        email: profile?.email ?? null,
        totalVisits: p.totalVisits,
        confirmedVisits: p.confirmedVisits,
        uniqueBreweries: breweryId === 'all' ? 1 : 1,
        breweryBreakdown: [],
        lastVisitedAt: p.lastVisitedAt,
      }
    })
    .sort((a, b) => b.totalVisits - a.totalVisits)

  const byDay: BreweryVisitDayRow[] = Array.from(dayMap.values())
    .map((d) => ({
      ymd: d.ymd,
      dateLabel: formatEventDateShort(d.ymd),
      totalVisits: d.totalVisits,
      confirmedVisits: d.confirmedVisits,
      uniqueUsers: d.users.size,
      uniqueBreweries: 1,
    }))
    .sort((a, b) => b.ymd.localeCompare(a.ymd))

  const breweryNameById = new Map(result.byBrewery.map((b) => [b.breweryId, b.breweryName]))
  const recent: BreweryVisitRecentRow[] = [...rows]
    .sort((a, b) => b.visitedAt.localeCompare(a.visitedAt))
    .slice(0, 150)
    .map((r, i) => {
      const profile = profileByUser.get(r.userId)
      return {
        id: `${r.userId}-${r.visitedAt}-${i}`,
        userId: r.userId,
        displayName: profile?.displayName ?? null,
        email: profile?.email ?? null,
        breweryId: r.breweryId,
        breweryName: breweryNameById.get(r.breweryId) ?? 'Brewery',
        visitedAt: r.visitedAt,
        confirmed: r.confirmed,
        source: null,
      }
    })

  const confirmedCounts = new Map<string, number>()
  for (const d of byDay) {
    confirmedCounts.set(d.ymd, d.confirmedVisits)
  }
  const last90Days = buildDailyChart([
    { key: 'confirmed', label: 'Confirmed', color: Colors.success, counts: confirmedCounts },
  ])

  return { summary, people, byDay, recent, last90Days }
}

type ProfileLite = { display_name: string | null; email: string | null }

async function fetchProfilesByIds(
  client: ReturnType<typeof getReadClient>,
  userIds: string[]
): Promise<Map<string, ProfileLite>> {
  const map = new Map<string, ProfileLite>()
  const unique = [...new Set(userIds.filter(Boolean))]
  if (unique.length === 0) return map

  const chunkSize = 200
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize)
    const { data, error } = await client
      .from('profiles')
      .select('id, display_name, email')
      .in('id', chunk)

    if (error) {
      console.error('Error fetching profiles for visits admin:', error)
      continue
    }
    for (const p of data ?? []) {
      map.set(p.id as string, {
        display_name: (p.display_name as string | null) ?? null,
        email: (p.email as string | null) ?? null,
      })
    }
  }
  return map
}

function formatBreweryLabel(name: string | null | undefined, location: string | null | undefined): string {
  const breweryName = (name || '').trim() || 'Unknown brewery'
  const loc = (location || '').trim()
  return loc ? `${breweryName} · ${loc}` : breweryName
}

async function fetchBreweryNames(
  client: ReturnType<typeof getReadClient>,
  breweryIds: string[]
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const unique = [...new Set(breweryIds.filter(Boolean))]
  if (unique.length === 0) return map

  const chunkSize = 200
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize)
    const { data, error } = await client
      .from('breweries')
      .select('id, name, location')
      .in('id', chunk)
    if (error) {
      console.error('Error fetching brewery names for visits admin:', error)
      continue
    }
    for (const b of data ?? []) {
      map.set(
        b.id as string,
        formatBreweryLabel(b.name as string | null, b.location as string | null)
      )
    }
  }
  return map
}

type VisitRow = {
  id: string
  user_id: string
  brewery_id: string
  visited_at: string
  is_visit_confirmed: boolean | null
  source: string | null
}

/**
 * PostgREST often caps a single response at 1000 rows even when `.limit()` is higher.
 * Page with `.range()` until exhausted so tallies keep growing.
 */
async function fetchAllBreweryVisits(
  client: ReturnType<typeof getReadClient>,
  breweryIds?: string[] | null,
  confirmedOnly = false,
): Promise<{ visits: VisitRow[]; error: string | null }> {
  const pageSize = 1000
  const maxRows = 50000
  const visits: VisitRow[] = []
  const ids = [...new Set((breweryIds ?? []).map((id) => id.trim()).filter(Boolean))]

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = from + pageSize - 1
    let query = client
      .from('brewery_visits')
      .select('id, user_id, brewery_id, visited_at, is_visit_confirmed, source')
      .order('visited_at', { ascending: false })
      .range(from, to)
    if (confirmedOnly) {
      query = query.eq('is_visit_confirmed', true)
    }
    if (ids.length === 1) {
      query = query.eq('brewery_id', ids[0])
    } else if (ids.length > 1) {
      query = query.in('brewery_id', ids)
    }

    const { data, error } = await query

    if (error) {
      console.error('Error fetching brewery_visits page:', error)
      return { visits, error: error.message }
    }

    const page = (data ?? []) as VisitRow[]
    visits.push(...page)
    if (page.length < pageSize) break
  }

  return { visits, error: null }
}

/**
 * Load brewery visits for admin: people leaderboard, daily counts, brewery totals.
 * Pass `breweryIds` to scope to one or more locations (brewery staff admin).
 */
export async function getBreweryVisitsOverview(opts?: {
  breweryIds?: string[] | null
  /** When true, only confirmed check-ins are included (brewery staff view). */
  confirmedOnly?: boolean
}): Promise<BreweryVisitsResult> {
  const client = getReadClient()
  const summary = emptySummary()

  try {
    const { visits, error } = await fetchAllBreweryVisits(
      client,
      opts?.breweryIds,
      Boolean(opts?.confirmedOnly),
    )

    const confirmedOnly = Boolean(opts?.confirmedOnly)
    const includeFilterRows = Boolean(opts?.breweryIds?.length)

    if (error && visits.length === 0) {
      return {
        summary,
        people: [],
        byDay: [],
        byBrewery: [],
        recent: [],
        last90Days: emptyLast90(confirmedOnly),
        filterRows: includeFilterRows ? [] : undefined,
        error,
      }
    }

    const today = getTodayMountainDateString()

    summary.totalVisits = visits.length
    summary.confirmedVisits = visits.filter((v) => Boolean(v.is_visit_confirmed)).length
    summary.uniqueUsers = new Set(visits.map((v) => v.user_id).filter(Boolean)).size
    summary.uniqueBreweries = new Set(visits.map((v) => v.brewery_id).filter(Boolean)).size

    let visitsToday = 0
    let confirmedToday = 0
    for (const v of visits) {
      const ymd = normalizeEventDateToMountainTime(v.visited_at)
      if (ymd === today) {
        visitsToday += 1
        if (v.is_visit_confirmed) confirmedToday += 1
      }
    }
    summary.visitsToday = visitsToday
    summary.confirmedToday = confirmedToday

    const [profiles, breweryNames] = await Promise.all([
      fetchProfilesByIds(
        client,
        visits.map((v) => v.user_id)
      ),
      fetchBreweryNames(
        client,
        visits.map((v) => v.brewery_id)
      ),
    ])

    type PersonAgg = {
      userId: string
      totalVisits: number
      confirmedVisits: number
      breweryCounts: Map<string, number>
      lastVisitedAt: string | null
    }
    const peopleMap = new Map<string, PersonAgg>()

    type DayAgg = {
      ymd: string
      totalVisits: number
      confirmedVisits: number
      users: Set<string>
      breweries: Set<string>
    }
    const dayMap = new Map<string, DayAgg>()

    type BreweryAgg = {
      breweryId: string
      totalVisits: number
      confirmedVisits: number
      users: Set<string>
    }
    const breweryMap = new Map<string, BreweryAgg>()

    for (const v of visits) {
      const userId = v.user_id
      const breweryId = v.brewery_id
      const visitedAt = v.visited_at
      const confirmed = Boolean(v.is_visit_confirmed)
      const ymd = normalizeEventDateToMountainTime(visitedAt)

      if (userId) {
        const person = peopleMap.get(userId) ?? {
          userId,
          totalVisits: 0,
          confirmedVisits: 0,
          breweryCounts: new Map<string, number>(),
          lastVisitedAt: null,
        }
        person.totalVisits += 1
        if (confirmed) person.confirmedVisits += 1
        if (breweryId) {
          person.breweryCounts.set(breweryId, (person.breweryCounts.get(breweryId) ?? 0) + 1)
        }
        if (!person.lastVisitedAt || visitedAt > person.lastVisitedAt) {
          person.lastVisitedAt = visitedAt
        }
        peopleMap.set(userId, person)
      }

      const day = dayMap.get(ymd) ?? {
        ymd,
        totalVisits: 0,
        confirmedVisits: 0,
        users: new Set<string>(),
        breweries: new Set<string>(),
      }
      day.totalVisits += 1
      if (confirmed) day.confirmedVisits += 1
      if (userId) day.users.add(userId)
      if (breweryId) day.breweries.add(breweryId)
      dayMap.set(ymd, day)

      if (breweryId) {
        const brewery = breweryMap.get(breweryId) ?? {
          breweryId,
          totalVisits: 0,
          confirmedVisits: 0,
          users: new Set<string>(),
        }
        brewery.totalVisits += 1
        if (confirmed) brewery.confirmedVisits += 1
        if (userId) brewery.users.add(userId)
        breweryMap.set(breweryId, brewery)
      }
    }

    const people: BreweryVisitPersonRow[] = Array.from(peopleMap.values())
      .map((p) => {
        const profile = profiles.get(p.userId)
        const breweryBreakdown = [...p.breweryCounts.entries()]
          .map(([breweryId, count]) => ({
            breweryId,
            breweryName: breweryNames.get(breweryId) ?? 'Unknown brewery',
            count,
          }))
          .sort((a, b) => b.count - a.count || a.breweryName.localeCompare(b.breweryName))
        return {
          userId: p.userId,
          displayName: profile?.display_name ?? null,
          email: profile?.email ?? null,
          totalVisits: p.totalVisits,
          confirmedVisits: p.confirmedVisits,
          uniqueBreweries: breweryBreakdown.length,
          breweryBreakdown,
          lastVisitedAt: p.lastVisitedAt,
        }
      })
      .sort((a, b) => {
        if (b.totalVisits !== a.totalVisits) return b.totalVisits - a.totalVisits
        if (b.confirmedVisits !== a.confirmedVisits) return b.confirmedVisits - a.confirmedVisits
        const aKey = (a.displayName || a.email || a.userId).toLowerCase()
        const bKey = (b.displayName || b.email || b.userId).toLowerCase()
        return aKey.localeCompare(bKey)
      })

    const byDay: BreweryVisitDayRow[] = Array.from(dayMap.values())
      .map((d) => ({
        ymd: d.ymd,
        dateLabel: formatEventDateShort(d.ymd),
        totalVisits: d.totalVisits,
        confirmedVisits: d.confirmedVisits,
        uniqueUsers: d.users.size,
        uniqueBreweries: d.breweries.size,
      }))
      .sort((a, b) => b.ymd.localeCompare(a.ymd))

    const byBrewery: BreweryVisitBreweryRow[] = Array.from(breweryMap.values())
      .map((b) => ({
        breweryId: b.breweryId,
        breweryName: breweryNames.get(b.breweryId) ?? 'Unknown brewery',
        totalVisits: b.totalVisits,
        confirmedVisits: b.confirmedVisits,
        uniqueUsers: b.users.size,
      }))
      .sort(
        (a, b) =>
          b.totalVisits - a.totalVisits || a.breweryName.localeCompare(b.breweryName)
      )

    const recent: BreweryVisitRecentRow[] = visits.slice(0, 150).map((v) => {
      const userId = v.user_id
      const profile = profiles.get(userId)
      const breweryId = v.brewery_id
      return {
        id: v.id,
        userId,
        displayName: profile?.display_name ?? null,
        email: profile?.email ?? null,
        breweryId,
        breweryName: breweryNames.get(breweryId) ?? 'Unknown brewery',
        visitedAt: v.visited_at,
        confirmed: Boolean(v.is_visit_confirmed),
        source: v.source ?? null,
      }
    })

    const visitCounts = new Map<string, number>()
    const confirmedCounts = new Map<string, number>()
    for (const d of byDay) {
      visitCounts.set(d.ymd, d.totalVisits)
      confirmedCounts.set(d.ymd, d.confirmedVisits)
    }
    const last90Days = confirmedOnly
      ? buildDailyChart([
          {
            key: 'confirmed',
            label: 'Confirmed',
            color: Colors.success,
            counts: confirmedCounts,
          },
        ])
      : buildDailyChart([
          { key: 'visits', label: 'Visits', color: Colors.primary, counts: visitCounts },
          {
            key: 'confirmed',
            label: 'Confirmed',
            color: Colors.success,
            counts: confirmedCounts,
          },
        ])

    const filterRows: BreweryVisitFilterRow[] = includeFilterRows
      ? visits.map((v) => ({
          breweryId: v.brewery_id,
          userId: v.user_id,
          visitedAt: v.visited_at,
          confirmed: Boolean(v.is_visit_confirmed),
        }))
      : []

    return {
      summary,
      people,
      byDay,
      byBrewery,
      recent,
      last90Days,
      // Always send an array for staff so location filtering can rebuild totals.
      filterRows: includeFilterRows ? filterRows : undefined,
      error: error
        ? `Loaded ${visits.length.toLocaleString()} visits with a partial read error: ${error}`
        : null,
    }
  } catch (err) {
    console.error('getBreweryVisitsOverview failed:', err)
    return {
      summary,
      people: [],
      byDay: [],
      byBrewery: [],
      recent: [],
      last90Days: emptyLast90(Boolean(opts?.confirmedOnly)),
      filterRows: opts?.breweryIds?.length ? [] : undefined,
      error: err instanceof Error ? err.message : 'Failed to load brewery visits',
    }
  }
}
