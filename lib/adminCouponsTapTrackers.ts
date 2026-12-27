/**
 * Admin overview: coupon usage + pour-contest (tap tracker) progress.
 * Reads user_coupons, pour_contest_runs, profiles, breweries.
 */

import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { supabase } from '@/lib/supabase'
import { buildDailyChart, countByMountainDay, type DailyChartModel } from '@/lib/adminDailySeries'
import { Colors } from '@/lib/colors'
import { normalizeEventDateToMountainTime } from '@/lib/utils'

function getReadClient() {
  return getSupabaseAdmin() ?? supabase
}

export type CouponUsagePersonRow = {
  userId: string
  displayName: string | null
  email: string | null
  awardedCount: number
  redeemedCount: number
  readyCount: number
  breweryNames: string[]
  lastAwardedAt: string | null
  lastRedeemedAt: string | null
}

export type CouponAwardRow = {
  id: string
  userId: string | null
  deviceId: string | null
  displayName: string | null
  email: string | null
  breweryId: string
  breweryName: string
  kind: string
  status: string
  source: string
  offerLabel: string | null
  awardedAt: string
  redeemedAt: string | null
  expiresAt: string | null
}

export type TapTrackerProgressRow = {
  runId: string
  userId: string
  displayName: string | null
  email: string | null
  breweryId: string
  breweryName: string
  status: string
  visitsCounted: number
  visitsRequired: number
  startedAt: string
  completedAt: string | null
  closedAt: string | null
  closeReason: string | null
  couponPourCounted: boolean
  /** Closed with full visits → reward coupon was awarded. */
  couponAwarded: boolean
  optedInAt: string | null
}

/** People who finished a tap tracker (closed + visits_counted === visits_required). */
export type TapTrackerCompleterRow = {
  userId: string
  displayName: string | null
  email: string | null
  completedRuns: number
  breweryNames: string[]
  lastCompletedAt: string | null
}

export type PourEnrollmentRow = {
  id: string
  userId: string
  displayName: string | null
  email: string | null
  breweryId: string
  breweryName: string
  optedInAt: string | null
  optedOutAt: string | null
  active: boolean
}

export type CouponsTapTrackersSummary = {
  couponsAwarded: number
  couponsRedeemed: number
  /** Redeemed $1-off starter coupons (catalog offers matching $1). */
  oneDollarCouponsRedeemed: number
  uniqueUsersWithCoupon: number
  uniqueUsersRedeemed: number
  guestDeviceCoupons: number
  activeTapTrackers: number
  rewardedTapTrackers: number
  closedTapTrackers: number
  /** Closed runs where visits_counted === visits_required (free beers given). */
  completedTapTrackersCouponAwarded: number
  /** Unique people with at least one completed tap tracker (free beer). */
  uniqueUsersTapTrackerCouponAwarded: number
  /** Active trackers at 0–3 visits (not yet completed). */
  tapTrackersInProgress: number
  activeEnrollments: number
  /** Unique users with at least one pour_contest_run (any status). */
  uniqueUsersStarted: number
  /** Active trackers with exactly 0 visits counted. */
  trackersAt0Visits: number
  /** Active trackers with exactly 1 visit counted. */
  trackersAt1Visit: number
  /** Active trackers with exactly 2 visits counted. */
  trackersAt2Visits: number
  /** Active trackers with exactly 3 visits counted. */
  trackersAt3Visits: number
}

export type CouponsTapTrackersResult = {
  summary: CouponsTapTrackersSummary
  people: CouponUsagePersonRow[]
  tapTrackerCompleters: TapTrackerCompleterRow[]
  recentAwards: CouponAwardRow[]
  tapTrackers: TapTrackerProgressRow[]
  enrollments: PourEnrollmentRow[]
  /** Started and completed tap trackers by day. Brewery visits are overlaid in the UI. */
  tapTrackerLast90Days: DailyChartModel
  /** Coupons redeemed by day. */
  couponsRedeemedLast90Days: DailyChartModel
  /** Earliest tap-tracker start date (Mountain Time) per brewery. */
  firstTapTrackerStarts: FirstTapTrackerStart[]
  /** @deprecated Prefer tapTrackerLast90Days + couponsRedeemedLast90Days. */
  last90Days: DailyChartModel
  error: string | null
}

/** Mountain Time day the first pour-contest run started at a brewery. */
export type FirstTapTrackerStart = {
  breweryId: string
  startedOn: string
}

function buildTapTrackerLast90Chart(
  started: Map<string, number>,
  completed: Map<string, number>,
): DailyChartModel {
  return buildDailyChart([
    { key: 'started', label: 'Started', color: Colors.primary, counts: started },
    { key: 'completed', label: 'Completed', color: Colors.success, counts: completed },
  ])
}

const emptyTapTrackerLast90 = (): DailyChartModel =>
  buildTapTrackerLast90Chart(new Map(), new Map())

const emptyCouponsRedeemedLast90 = (): DailyChartModel =>
  buildDailyChart([
    { key: 'redeemed', label: 'Redeemed', color: '#B8860B', counts: new Map() },
  ])

const emptyLast90 = (): DailyChartModel =>
  buildDailyChart([
    { key: 'started', label: 'Started', color: Colors.primary, counts: new Map() },
    { key: 'completed', label: 'Completed', color: Colors.success, counts: new Map() },
    { key: 'redeemed', label: 'Redeemed', color: '#B8860B', counts: new Map() },
  ])

/** Closed + full visit requirement ⇒ a reward coupon was awarded for that run. */
export function isTapTrackerCouponAwarded(run: {
  status: string
  visits_counted?: number | null
  visits_required?: number | null
  visitsCounted?: number | null
  visitsRequired?: number | null
}): boolean {
  if (run.status !== 'closed') return false
  const counted = Number(run.visits_counted ?? run.visitsCounted) || 0
  const required = Number(run.visits_required ?? run.visitsRequired) || 0
  return required > 0 && counted === required
}

const emptySummary = (): CouponsTapTrackersSummary => ({
  couponsAwarded: 0,
  couponsRedeemed: 0,
  oneDollarCouponsRedeemed: 0,
  uniqueUsersWithCoupon: 0,
  uniqueUsersRedeemed: 0,
  guestDeviceCoupons: 0,
  activeTapTrackers: 0,
  rewardedTapTrackers: 0,
  closedTapTrackers: 0,
  completedTapTrackersCouponAwarded: 0,
  uniqueUsersTapTrackerCouponAwarded: 0,
  tapTrackersInProgress: 0,
  activeEnrollments: 0,
  uniqueUsersStarted: 0,
  trackersAt0Visits: 0,
  trackersAt1Visit: 0,
  trackersAt2Visits: 0,
  trackersAt3Visits: 0,
})

function isOneDollarOfferLabel(label: string | null | undefined): boolean {
  if (!label) return false
  const t = label.toLowerCase()
  return (
    t.includes('$1') ||
    t.includes('1 off') ||
    t.includes('one dollar') ||
    t.includes('$1-off') ||
    /\b1\s*\$\b/.test(t)
  )
}

export function emptyCouponsTapTrackersResult(error: string | null = null): CouponsTapTrackersResult {
  return {
    summary: emptySummary(),
    people: [],
    tapTrackerCompleters: [],
    recentAwards: [],
    tapTrackers: [],
    enrollments: [],
    tapTrackerLast90Days: emptyTapTrackerLast90(),
    couponsRedeemedLast90Days: emptyCouponsRedeemedLast90(),
    firstTapTrackerStarts: [],
    last90Days: emptyLast90(),
    error,
  }
}

function rememberFirstStart(
  first: Map<string, string>,
  breweryId: string | null | undefined,
  startedAt: string | null | undefined,
) {
  if (!breweryId || !startedAt) return
  const ymd = normalizeEventDateToMountainTime(startedAt)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return
  const existing = first.get(breweryId)
  if (!existing || ymd < existing) first.set(breweryId, ymd)
}

/** Oldest pour_contest_runs.started_at per brewery, as a Mountain Time date. */
async function fetchFirstTapTrackerStarts(
  client: ReturnType<typeof getReadClient>,
  scopeIds: string[],
): Promise<FirstTapTrackerStart[]> {
  const pageSize = 1000
  const maxRows = 50000
  const first = new Map<string, string>()
  for (let from = 0; from < maxRows; from += pageSize) {
    let query = client
      .from('pour_contest_runs')
      .select('brewery_id, started_at')
      .not('started_at', 'is', null)
      .order('started_at', { ascending: true })
      .range(from, from + pageSize - 1)
    if (scopeIds.length === 1) query = query.eq('brewery_id', scopeIds[0])
    else if (scopeIds.length > 1) query = query.in('brewery_id', scopeIds)
    const { data, error } = await query
    if (error) {
      console.error('Error fetching first tap tracker starts:', error)
      break
    }
    const page = data ?? []
    for (const row of page) {
      // Ascending order: the first row we see for a brewery is its earliest start.
      if (row.brewery_id && first.has(row.brewery_id)) continue
      rememberFirstStart(first, row.brewery_id, row.started_at)
    }
    if (page.length < pageSize) break
  }
  return [...first.entries()].map(([breweryId, startedOn]) => ({ breweryId, startedOn }))
}

function isOneDollarCoupon(row: Pick<CouponAwardRow, 'source' | 'offerLabel'>): boolean {
  // Free-beer / tap-tracker reward coupons are source=pour_contest — never count those.
  if (row.source === 'pour_contest') return false
  if (row.source === 'catalog') return true
  return isOneDollarOfferLabel(row.offerLabel)
}

/** Rebuild summary + charts + lists for the staff location dropdown. */
export function sliceCouponsTapTrackersResult(
  result: CouponsTapTrackersResult,
  breweryId: string | 'all',
): Pick<
  CouponsTapTrackersResult,
  | 'summary'
  | 'people'
  | 'tapTrackerCompleters'
  | 'recentAwards'
  | 'tapTrackers'
  | 'enrollments'
  | 'tapTrackerLast90Days'
  | 'couponsRedeemedLast90Days'
> {
  if (breweryId === 'all') {
    return {
      summary: result.summary,
      people: result.people,
      tapTrackerCompleters: result.tapTrackerCompleters,
      recentAwards: result.recentAwards,
      tapTrackers: result.tapTrackers,
      enrollments: result.enrollments,
      tapTrackerLast90Days: result.tapTrackerLast90Days,
      couponsRedeemedLast90Days: result.couponsRedeemedLast90Days,
    }
  }

  const tapTrackers = result.tapTrackers.filter((row) => row.breweryId === breweryId)
  const recentAwards = result.recentAwards.filter((row) => row.breweryId === breweryId)
  const enrollments = result.enrollments.filter((row) => row.breweryId === breweryId)

  const completedRuns = tapTrackers.filter((row) => row.couponAwarded)
  const completersMap = new Map<string, TapTrackerCompleterRow>()
  for (const row of completedRuns) {
    const existing = completersMap.get(row.userId) ?? {
      userId: row.userId,
      displayName: row.displayName,
      email: row.email,
      completedRuns: 0,
      breweryNames: [],
      lastCompletedAt: null,
    }
    existing.completedRuns += 1
    if (!existing.breweryNames.includes(row.breweryName)) {
      existing.breweryNames.push(row.breweryName)
    }
    const completedAt = row.closedAt || row.completedAt
    if (completedAt && (!existing.lastCompletedAt || completedAt > existing.lastCompletedAt)) {
      existing.lastCompletedAt = completedAt
    }
    completersMap.set(row.userId, existing)
  }
  const tapTrackerCompleters = Array.from(completersMap.values()).sort((a, b) => {
    if (b.completedRuns !== a.completedRuns) return b.completedRuns - a.completedRuns
    const aKey = (a.displayName || a.email || a.userId).toLowerCase()
    const bKey = (b.displayName || b.email || b.userId).toLowerCase()
    return aKey.localeCompare(bKey)
  })

  const peopleMap = new Map<string, CouponUsagePersonRow>()
  for (const c of recentAwards) {
    const uid = c.userId
    if (!uid) continue
    const existing = peopleMap.get(uid) ?? {
      userId: uid,
      displayName: c.displayName,
      email: c.email,
      awardedCount: 0,
      redeemedCount: 0,
      readyCount: 0,
      breweryNames: [],
      lastAwardedAt: null,
      lastRedeemedAt: null,
    }
    existing.awardedCount += 1
    if (c.status === 'redeemed' || c.redeemedAt) existing.redeemedCount += 1
    if (c.status === 'ready') existing.readyCount += 1
    if (!existing.breweryNames.includes(c.breweryName)) {
      existing.breweryNames.push(c.breweryName)
    }
    if (!existing.lastAwardedAt || c.awardedAt > existing.lastAwardedAt) {
      existing.lastAwardedAt = c.awardedAt
    }
    if (c.redeemedAt && (!existing.lastRedeemedAt || c.redeemedAt > existing.lastRedeemedAt)) {
      existing.lastRedeemedAt = c.redeemedAt
    }
    peopleMap.set(uid, existing)
  }
  const people = Array.from(peopleMap.values()).sort((a, b) => {
    if (b.redeemedCount !== a.redeemedCount) return b.redeemedCount - a.redeemedCount
    if (b.awardedCount !== a.awardedCount) return b.awardedCount - a.awardedCount
    const aKey = (a.displayName || a.email || a.userId).toLowerCase()
    const bKey = (b.displayName || b.email || b.userId).toLowerCase()
    return aKey.localeCompare(bKey)
  })

  const redeemedAwards = recentAwards.filter((c) => c.status === 'redeemed' || c.redeemedAt)
  const oneDollarRedeemed = redeemedAwards.filter(isOneDollarCoupon)
  const summary: CouponsTapTrackersSummary = {
    ...emptySummary(),
    couponsAwarded: recentAwards.length,
    couponsRedeemed: oneDollarRedeemed.length,
    oneDollarCouponsRedeemed: oneDollarRedeemed.length,
    uniqueUsersWithCoupon: people.length,
    uniqueUsersRedeemed: people.filter((p) => p.redeemedCount > 0).length,
    guestDeviceCoupons: recentAwards.filter((c) => !c.userId && c.deviceId).length,
    activeTapTrackers: tapTrackers.filter((r) => r.status === 'active').length,
    rewardedTapTrackers: tapTrackers.filter((r) => r.status === 'rewarded').length,
    closedTapTrackers: tapTrackers.filter((r) => r.status === 'closed').length,
    completedTapTrackersCouponAwarded: completedRuns.length,
    uniqueUsersTapTrackerCouponAwarded: completersMap.size,
    tapTrackersInProgress: tapTrackers.filter((r) => {
      if (r.status !== 'active') return false
      return r.visitsCounted >= 0 && r.visitsCounted <= 3
    }).length,
    activeEnrollments: enrollments.filter((e) => e.active).length,
    uniqueUsersStarted: new Set(tapTrackers.map((r) => r.userId).filter(Boolean)).size,
    trackersAt0Visits: tapTrackers.filter(
      (r) => r.status === 'active' && r.visitsCounted === 0
    ).length,
    trackersAt1Visit: tapTrackers.filter(
      (r) => r.status === 'active' && r.visitsCounted === 1
    ).length,
    trackersAt2Visits: tapTrackers.filter(
      (r) => r.status === 'active' && r.visitsCounted === 2
    ).length,
    trackersAt3Visits: tapTrackers.filter(
      (r) => r.status === 'active' && r.visitsCounted === 3
    ).length,
  }

  const tapTrackerLast90Days = buildTapTrackerLast90Chart(
    countByMountainDay(tapTrackers.map((r) => r.startedAt)),
    countByMountainDay(completedRuns.map((r) => r.closedAt || r.completedAt)),
  )
  const couponsRedeemedLast90Days = buildDailyChart([
    {
      key: 'redeemed',
      label: 'Redeemed',
      color: '#B8860B',
      counts: countByMountainDay(
        oneDollarRedeemed.map((c) => c.redeemedAt || c.awardedAt)
      ),
    },
  ])

  return {
    summary,
    people,
    tapTrackerCompleters,
    recentAwards,
    tapTrackers,
    enrollments,
    tapTrackerLast90Days,
    couponsRedeemedLast90Days,
  }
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
      console.error('Error fetching profiles for coupon admin:', error)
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

  const { data, error } = await client
    .from('breweries')
    .select('id, name, location')
    .in('id', unique)
  if (error) {
    console.error('Error fetching brewery names for coupon admin:', error)
    return map
  }
  for (const b of data ?? []) {
    map.set(
      b.id as string,
      formatBreweryLabel(b.name as string | null, b.location as string | null)
    )
  }
  return map
}

async function fetchOfferLabels(
  client: ReturnType<typeof getReadClient>,
  offerIds: string[]
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const unique = [...new Set(offerIds.filter(Boolean))]
  if (unique.length === 0) return map

  const { data, error } = await client.from('coupon_offers').select('*').in('id', unique)

  if (error) {
    console.error('Error fetching coupon_offers:', error)
    return map
  }

  for (const row of data ?? []) {
    const record = row as Record<string, unknown>
    const candidates = ['title', 'name', 'headline', 'label', 'description']
    let label: string | null = null
    for (const key of candidates) {
      const value = record[key]
      if (typeof value === 'string' && value.trim()) {
        label = value.trim()
        break
      }
    }
    map.set(String(record.id), label || String(record.id).slice(0, 8))
  }
  return map
}

/**
 * Load coupon + tap-tracker admin overview.
 * Caps recent award rows for the detail table; people/trackers aggregate from full pages.
 * Pass a brewery id, or an array of ids to scope (staff multi-location).
 */
export async function getCouponsTapTrackersOverview(
  breweryIdOrIds?: string | string[] | null,
): Promise<CouponsTapTrackersResult> {
  const client = getReadClient()
  const summary = emptySummary()
  const scopeIds = [
    ...new Set(
      (Array.isArray(breweryIdOrIds)
        ? breweryIdOrIds
        : breweryIdOrIds
          ? [breweryIdOrIds]
          : []
      )
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ]

  try {
    let couponsQuery = client
      .from('user_coupons')
      .select(
        'id, offer_id, user_id, device_id, brewery_id, kind, status, awarded_at, redeemed_at, expires_at, source'
      )
      .order('awarded_at', { ascending: false })
      .limit(5000)
    let runsQuery = client
      .from('pour_contest_runs')
      .select(
        `
          id,
          user_id,
          brewery_id,
          enrollment_id,
          status,
          visits_required,
          visits_counted,
          started_at,
          completed_at,
          closed_at,
          close_reason,
          coupon_pour_counted
        `
      )
      .order('started_at', { ascending: false })
      .limit(5000)
    let enrollmentsQuery = client
      .from('user_pour_enrollments')
      .select('id, user_id, brewery_id, opted_in_at, opted_out_at')
      .order('opted_in_at', { ascending: false })
      .limit(5000)

    if (scopeIds.length === 1) {
      couponsQuery = couponsQuery.eq('brewery_id', scopeIds[0])
      runsQuery = runsQuery.eq('brewery_id', scopeIds[0])
      enrollmentsQuery = enrollmentsQuery.eq('brewery_id', scopeIds[0])
    } else if (scopeIds.length > 1) {
      couponsQuery = couponsQuery.in('brewery_id', scopeIds)
      runsQuery = runsQuery.in('brewery_id', scopeIds)
      enrollmentsQuery = enrollmentsQuery.in('brewery_id', scopeIds)
    }

    const [couponsResult, runsResult, enrollmentsResult, firstTapTrackerStarts] = await Promise.all([
      couponsQuery,
      runsQuery,
      enrollmentsQuery,
      fetchFirstTapTrackerStarts(client, scopeIds),
    ])

    if (couponsResult.error) {
      console.error('Error fetching user_coupons:', couponsResult.error)
      return {
        summary,
        people: [],
        tapTrackerCompleters: [],
        recentAwards: [],
        tapTrackers: [],
        enrollments: [],
        tapTrackerLast90Days: emptyTapTrackerLast90(),
        couponsRedeemedLast90Days: emptyCouponsRedeemedLast90(),
        firstTapTrackerStarts,
        last90Days: emptyLast90(),
        error: couponsResult.error.message,
      }
    }
    if (runsResult.error) {
      console.error('Error fetching pour_contest_runs:', runsResult.error)
      return {
        summary,
        people: [],
        tapTrackerCompleters: [],
        recentAwards: [],
        tapTrackers: [],
        enrollments: [],
        tapTrackerLast90Days: emptyTapTrackerLast90(),
        couponsRedeemedLast90Days: emptyCouponsRedeemedLast90(),
        firstTapTrackerStarts,
        last90Days: emptyLast90(),
        error: runsResult.error.message,
      }
    }
    if (enrollmentsResult.error) {
      console.warn('user_pour_enrollments read failed:', enrollmentsResult.error.message)
    }

    const coupons = couponsResult.data ?? []
    const runs = runsResult.data ?? []
    const enrollments = enrollmentsResult.data ?? []
    const activeEnrollments = enrollments.filter((e) => !e.opted_out_at)

    summary.couponsAwarded = coupons.length
    summary.guestDeviceCoupons = coupons.filter((c) => !c.user_id && c.device_id).length
    summary.activeEnrollments = activeEnrollments.length
    summary.activeTapTrackers = runs.filter((r) => r.status === 'active').length
    summary.rewardedTapTrackers = runs.filter((r) => r.status === 'rewarded').length
    summary.closedTapTrackers = runs.filter((r) => r.status === 'closed').length

    const couponAwardedRuns = runs.filter((r) =>
      isTapTrackerCouponAwarded({
        status: r.status as string,
        visits_counted: r.visits_counted as number,
        visits_required: r.visits_required as number,
      })
    )
    summary.completedTapTrackersCouponAwarded = couponAwardedRuns.length
    summary.uniqueUsersTapTrackerCouponAwarded = new Set(
      couponAwardedRuns.map((r) => r.user_id as string)
    ).size

    summary.tapTrackersInProgress = runs.filter((r) => {
      if ((r.status as string) !== 'active') return false
      const visits = Number(r.visits_counted) || 0
      return visits >= 0 && visits <= 3
    }).length

    summary.uniqueUsersStarted = new Set(
      runs.map((r) => r.user_id as string).filter(Boolean)
    ).size
    summary.trackersAt0Visits = runs.filter(
      (r) => (r.status as string) === 'active' && Number(r.visits_counted) === 0
    ).length
    summary.trackersAt1Visit = runs.filter(
      (r) => (r.status as string) === 'active' && Number(r.visits_counted) === 1
    ).length
    summary.trackersAt2Visits = runs.filter(
      (r) => (r.status as string) === 'active' && Number(r.visits_counted) === 2
    ).length
    summary.trackersAt3Visits = runs.filter(
      (r) => (r.status as string) === 'active' && Number(r.visits_counted) === 3
    ).length

    const userIdsWithCoupon = new Set<string>()
    const userIdsRedeemed = new Set<string>()
    for (const c of coupons) {
      if (c.user_id) {
        userIdsWithCoupon.add(c.user_id as string)
        if (c.status === 'redeemed' || c.redeemed_at) {
          userIdsRedeemed.add(c.user_id as string)
        }
      }
    }
    summary.uniqueUsersWithCoupon = userIdsWithCoupon.size
    summary.uniqueUsersRedeemed = userIdsRedeemed.size

    const allUserIds = [
      ...userIdsWithCoupon,
      ...runs.map((r) => r.user_id as string),
      ...enrollments.map((e) => e.user_id as string),
    ]
    const allBreweryIds = [
      ...coupons.map((c) => c.brewery_id as string),
      ...runs.map((r) => r.brewery_id as string),
      ...enrollments.map((e) => e.brewery_id as string),
    ]
    const offerIds = coupons.map((c) => c.offer_id as string)

    const [profiles, breweryNames, offerLabels] = await Promise.all([
      fetchProfilesByIds(client, allUserIds),
      fetchBreweryNames(client, allBreweryIds),
      fetchOfferLabels(client, offerIds),
    ])

    // $1-off starter only — exclude tap-tracker / pour_contest free-beer coupons.
    const oneDollarRedeemedCoupons = coupons.filter((c) => {
      if (!(c.status === 'redeemed' || c.redeemed_at)) return false
      return isOneDollarCoupon({
        source: c.source as string,
        offerLabel: offerLabels.get(c.offer_id as string) ?? null,
      })
    })
    summary.oneDollarCouponsRedeemed = oneDollarRedeemedCoupons.length
    summary.couponsRedeemed = oneDollarRedeemedCoupons.length

    const enrollmentById = new Map<
      string,
      { opted_in_at: string | null; opted_out_at: string | null }
    >()
    for (const e of enrollments) {
      enrollmentById.set(e.id as string, {
        opted_in_at: (e.opted_in_at as string | null) ?? null,
        opted_out_at: (e.opted_out_at as string | null) ?? null,
      })
    }

    const peopleMap = new Map<string, CouponUsagePersonRow>()
    for (const c of coupons) {
      const uid = c.user_id as string | null
      if (!uid) continue
      const profile = profiles.get(uid)
      const breweryName = breweryNames.get(c.brewery_id as string) ?? 'Unknown brewery'
      const existing = peopleMap.get(uid) ?? {
        userId: uid,
        displayName: profile?.display_name ?? null,
        email: profile?.email ?? null,
        awardedCount: 0,
        redeemedCount: 0,
        readyCount: 0,
        breweryNames: [],
        lastAwardedAt: null,
        lastRedeemedAt: null,
      }
      existing.awardedCount += 1
      if (c.status === 'redeemed' || c.redeemed_at) existing.redeemedCount += 1
      if (c.status === 'ready') existing.readyCount += 1
      if (!existing.breweryNames.includes(breweryName)) {
        existing.breweryNames.push(breweryName)
      }
      const awardedAt = c.awarded_at as string
      if (!existing.lastAwardedAt || awardedAt > existing.lastAwardedAt) {
        existing.lastAwardedAt = awardedAt
      }
      const redeemedAt = c.redeemed_at as string | null
      if (redeemedAt && (!existing.lastRedeemedAt || redeemedAt > existing.lastRedeemedAt)) {
        existing.lastRedeemedAt = redeemedAt
      }
      peopleMap.set(uid, existing)
    }

    const people = Array.from(peopleMap.values()).sort((a, b) => {
      if (b.redeemedCount !== a.redeemedCount) return b.redeemedCount - a.redeemedCount
      if (b.awardedCount !== a.awardedCount) return b.awardedCount - a.awardedCount
      const aKey = (a.displayName || a.email || a.userId).toLowerCase()
      const bKey = (b.displayName || b.email || b.userId).toLowerCase()
      return aKey.localeCompare(bKey)
    })

    const recentAwards: CouponAwardRow[] = coupons.map((c) => {
      const uid = (c.user_id as string | null) ?? null
      const profile = uid ? profiles.get(uid) : undefined
      return {
        id: c.id as string,
        userId: uid,
        deviceId: (c.device_id as string | null) ?? null,
        displayName: profile?.display_name ?? null,
        email: profile?.email ?? null,
        breweryId: c.brewery_id as string,
        breweryName: breweryNames.get(c.brewery_id as string) ?? 'Unknown brewery',
        kind: c.kind as string,
        status: c.status as string,
        source: c.source as string,
        offerLabel: offerLabels.get(c.offer_id as string) ?? null,
        awardedAt: c.awarded_at as string,
        redeemedAt: (c.redeemed_at as string | null) ?? null,
        expiresAt: (c.expires_at as string | null) ?? null,
      }
    })

    const enrollmentRows: PourEnrollmentRow[] = enrollments.map((e) => {
      const uid = e.user_id as string
      const profile = profiles.get(uid)
      const optedOutAt = (e.opted_out_at as string | null) ?? null
      return {
        id: e.id as string,
        userId: uid,
        displayName: profile?.display_name ?? null,
        email: profile?.email ?? null,
        breweryId: e.brewery_id as string,
        breweryName: breweryNames.get(e.brewery_id as string) ?? 'Unknown brewery',
        optedInAt: (e.opted_in_at as string | null) ?? null,
        optedOutAt,
        active: !optedOutAt,
      }
    })
    enrollmentRows.sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1
      const aKey = a.optedInAt || ''
      const bKey = b.optedInAt || ''
      return bKey.localeCompare(aKey)
    })

    const tapTrackers: TapTrackerProgressRow[] = runs.map((r) => {
      const uid = r.user_id as string
      const profile = profiles.get(uid)
      const enrollment = enrollmentById.get(r.enrollment_id as string)
      const visitsCounted = Number(r.visits_counted) || 0
      const visitsRequired = Number(r.visits_required) || 0
      const status = r.status as string
      return {
        runId: r.id as string,
        userId: uid,
        displayName: profile?.display_name ?? null,
        email: profile?.email ?? null,
        breweryId: r.brewery_id as string,
        breweryName: breweryNames.get(r.brewery_id as string) ?? 'Unknown brewery',
        status,
        visitsCounted,
        visitsRequired,
        startedAt: r.started_at as string,
        completedAt: (r.completed_at as string | null) ?? null,
        closedAt: (r.closed_at as string | null) ?? null,
        closeReason: (r.close_reason as string | null) ?? null,
        couponPourCounted: Boolean(r.coupon_pour_counted),
        couponAwarded: isTapTrackerCouponAwarded({
          status,
          visitsCounted,
          visitsRequired,
        }),
        optedInAt: enrollment?.opted_in_at ?? null,
      }
    })

    const completersMap = new Map<string, TapTrackerCompleterRow>()
    for (const row of tapTrackers) {
      if (!row.couponAwarded) continue
      const existing = completersMap.get(row.userId) ?? {
        userId: row.userId,
        displayName: row.displayName,
        email: row.email,
        completedRuns: 0,
        breweryNames: [],
        lastCompletedAt: null,
      }
      existing.completedRuns += 1
      if (!existing.breweryNames.includes(row.breweryName)) {
        existing.breweryNames.push(row.breweryName)
      }
      const completedAt = row.closedAt || row.completedAt
      if (completedAt && (!existing.lastCompletedAt || completedAt > existing.lastCompletedAt)) {
        existing.lastCompletedAt = completedAt
      }
      completersMap.set(row.userId, existing)
    }
    const tapTrackerCompleters = Array.from(completersMap.values()).sort((a, b) => {
      if (b.completedRuns !== a.completedRuns) return b.completedRuns - a.completedRuns
      const aKey = (a.displayName || a.email || a.userId).toLowerCase()
      const bKey = (b.displayName || b.email || b.userId).toLowerCase()
      return aKey.localeCompare(bKey)
    })

    // Coupon-awarded completed first, then active/rewarded, then by progress
    tapTrackers.sort((a, b) => {
      if (a.couponAwarded !== b.couponAwarded) return a.couponAwarded ? -1 : 1
      const statusRank = (s: string) =>
        s === 'active' ? 0 : s === 'rewarded' ? 1 : 2
      const sr = statusRank(a.status) - statusRank(b.status)
      if (sr !== 0) return sr
      const progress =
        b.visitsCounted / Math.max(b.visitsRequired, 1) -
        a.visitsCounted / Math.max(a.visitsRequired, 1)
      if (progress !== 0) return progress
      return a.breweryName.localeCompare(b.breweryName)
    })

    const startedCounts = countByMountainDay(runs.map((r) => r.started_at as string | null))
    const completedCounts = countByMountainDay(
      couponAwardedRuns.map((r) => (r.closed_at as string | null) || (r.completed_at as string | null))
    )
    const redeemedCounts = countByMountainDay(
      oneDollarRedeemedCoupons.map(
        (c) => (c.redeemed_at as string | null) || (c.awarded_at as string | null)
      )
    )
    const startsByBrewery = new Map(firstTapTrackerStarts.map((row) => [row.breweryId, row.startedOn]))
    for (const run of runs) {
      rememberFirstStart(startsByBrewery, run.brewery_id as string | null, run.started_at as string | null)
    }
    const mergedFirstStarts = [...startsByBrewery.entries()].map(([breweryId, startedOn]) => ({
      breweryId,
      startedOn,
    }))

    const tapTrackerLast90Days = buildTapTrackerLast90Chart(startedCounts, completedCounts)
    const couponsRedeemedLast90Days = buildDailyChart([
      {
        key: 'redeemed',
        label: 'Redeemed',
        color: '#B8860B',
        counts: redeemedCounts,
      },
    ])
    const last90Days = buildDailyChart([
      {
        key: 'started',
        label: 'Started',
        color: Colors.primary,
        counts: startedCounts,
      },
      {
        key: 'completed',
        label: 'Completed',
        color: Colors.success,
        counts: completedCounts,
      },
      {
        key: 'redeemed',
        label: 'Redeemed',
        color: '#B8860B',
        counts: redeemedCounts,
      },
    ])

    return {
      summary,
      people,
      tapTrackerCompleters,
      recentAwards,
      tapTrackers,
      enrollments: enrollmentRows,
      tapTrackerLast90Days,
      couponsRedeemedLast90Days,
      firstTapTrackerStarts: mergedFirstStarts,
      last90Days,
      error: null,
    }
  } catch (err) {
    console.error('getCouponsTapTrackersOverview failed:', err)
    return {
      summary,
      people: [],
      tapTrackerCompleters: [],
      recentAwards: [],
      tapTrackers: [],
      enrollments: [],
      tapTrackerLast90Days: emptyTapTrackerLast90(),
      couponsRedeemedLast90Days: emptyCouponsRedeemedLast90(),
      firstTapTrackerStarts: [],
      last90Days: emptyLast90(),
      error: err instanceof Error ? err.message : 'Failed to load coupons / tap trackers',
    }
  }
}
