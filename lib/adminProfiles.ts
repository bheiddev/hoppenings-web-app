/**
 * Admin overview: profiles created, completeness, and day-over-day signups.
 */

import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { supabase } from '@/lib/supabase'
import { buildDailyChart, countByMountainDay, type DailyChartModel } from '@/lib/adminDailySeries'
import { Colors } from '@/lib/colors'
import {
  getTodayMountainDateString,
  normalizeEventDateToMountainTime,
} from '@/lib/utils'

function getReadClient() {
  return getSupabaseAdmin() ?? supabase
}

export type ProfilesSummary = {
  totalProfiles: number
  createdToday: number
  withDisplayName: number
  withAvatar: number
  withEmail: number
  completeProfiles: number
  missingDisplayName: number
  missingAvatar: number
  breweryAdmins: number
  siteAdmins: number
  byProvider: { provider: string; count: number }[]
}

export type ProfileRecentRow = {
  id: string
  email: string | null
  displayName: string | null
  avatarUrl: string | null
  provider: string | null
  createdAt: string | null
  hasDisplayName: boolean
  hasAvatar: boolean
  breweryAdmin: boolean
  siteAdmin: boolean
}

export type ProfilesResult = {
  summary: ProfilesSummary
  last90Days: DailyChartModel
  recent: ProfileRecentRow[]
  error: string | null
}

const emptySummary = (): ProfilesSummary => ({
  totalProfiles: 0,
  createdToday: 0,
  withDisplayName: 0,
  withAvatar: 0,
  withEmail: 0,
  completeProfiles: 0,
  missingDisplayName: 0,
  missingAvatar: 0,
  breweryAdmins: 0,
  siteAdmins: 0,
  byProvider: [],
})

const emptyLast90 = (): DailyChartModel =>
  buildDailyChart([
    { key: 'created', label: 'New profiles', color: Colors.primary, counts: new Map() },
  ])

type ProfileRow = {
  id: string
  email: string | null
  display_name: string | null
  avatar_url: string | null
  provider: string | null
  created_at: string | null
  admin: boolean | null
  brewery_admin: boolean | null
}

function hasText(value: string | null | undefined): boolean {
  return Boolean(value && value.trim())
}

/**
 * PostgREST often caps a single response at 1000 rows — page until exhausted.
 */
async function fetchAllProfiles(
  client: ReturnType<typeof getReadClient>
): Promise<{ profiles: ProfileRow[]; error: string | null }> {
  const pageSize = 1000
  const maxRows = 50000
  const profiles: ProfileRow[] = []

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = from + pageSize - 1
    const { data, error } = await client
      .from('profiles')
      .select(
        'id, email, display_name, avatar_url, provider, created_at, admin, brewery_admin'
      )
      .order('created_at', { ascending: false })
      .range(from, to)

    if (error) {
      console.error('Error fetching profiles page:', error)
      return { profiles, error: error.message }
    }

    const page = (data ?? []) as ProfileRow[]
    profiles.push(...page)
    if (page.length < pageSize) break
  }

  return { profiles, error: null }
}

export async function getProfilesOverview(): Promise<ProfilesResult> {
  const client = getReadClient()
  const summary = emptySummary()

  try {
    const { profiles, error } = await fetchAllProfiles(client)

    if (error && profiles.length === 0) {
      return {
        summary,
        last90Days: emptyLast90(),
        recent: [],
        error,
      }
    }

    const today = getTodayMountainDateString()
    const providerCounts = new Map<string, number>()

    summary.totalProfiles = profiles.length

    for (const p of profiles) {
      const named = hasText(p.display_name)
      const imaged = hasText(p.avatar_url)
      const emailed = hasText(p.email)
      const createdYmd = p.created_at ? normalizeEventDateToMountainTime(p.created_at) : null

      if (createdYmd === today) summary.createdToday += 1
      if (named) summary.withDisplayName += 1
      else summary.missingDisplayName += 1
      if (imaged) summary.withAvatar += 1
      else summary.missingAvatar += 1
      if (emailed) summary.withEmail += 1
      if (named && imaged) summary.completeProfiles += 1
      if (p.brewery_admin) summary.breweryAdmins += 1
      if (p.admin) summary.siteAdmins += 1

      const providerKey = (p.provider || 'unknown').trim().toLowerCase() || 'unknown'
      providerCounts.set(providerKey, (providerCounts.get(providerKey) ?? 0) + 1)
    }

    summary.byProvider = [...providerCounts.entries()]
      .map(([provider, count]) => ({ provider, count }))
      .sort((a, b) => b.count - a.count || a.provider.localeCompare(b.provider))

    const createdCounts = countByMountainDay(profiles.map((p) => p.created_at))
    const last90Days = buildDailyChart([
      {
        key: 'created',
        label: 'New profiles',
        color: Colors.primary,
        counts: createdCounts,
      },
    ])

    const recent: ProfileRecentRow[] = profiles.slice(0, 150).map((p) => ({
      id: p.id,
      email: p.email,
      displayName: p.display_name,
      avatarUrl: p.avatar_url,
      provider: p.provider,
      createdAt: p.created_at,
      hasDisplayName: hasText(p.display_name),
      hasAvatar: hasText(p.avatar_url),
      breweryAdmin: Boolean(p.brewery_admin),
      siteAdmin: Boolean(p.admin),
    }))

    return {
      summary,
      last90Days,
      recent,
      error: error
        ? `Loaded ${profiles.length.toLocaleString()} profiles with a partial read error: ${error}`
        : null,
    }
  } catch (err) {
    console.error('getProfilesOverview failed:', err)
    return {
      summary,
      last90Days: emptyLast90(),
      recent: [],
      error: err instanceof Error ? err.message : 'Failed to load profiles',
    }
  }
}
