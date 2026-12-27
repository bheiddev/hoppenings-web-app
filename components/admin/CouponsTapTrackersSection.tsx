'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  deletePourContestRun,
  deleteUserCoupon,
  deleteUserCouponsByUserId,
  deleteUserPourEnrollment,
  deleteUserTapTrackerByUserId,
} from '@/app/admin/actions'
import { AdminLineChart } from '@/components/admin/AdminLineChart'
import { AdminButton } from '@/components/breweriesEventsAdminButtons'
import { Colors } from '@/lib/colors'
import { countByMountainDay } from '@/lib/adminDailySeries'
import type { BreweryVisitsResult } from '@/lib/adminBreweryVisits'
import { emptyBreweryVisitsResult } from '@/lib/adminBreweryVisits'
import type {
  CouponAwardRow,
  CouponUsagePersonRow,
  CouponsTapTrackersResult,
  FirstTapTrackerStart,
  PourEnrollmentRow,
  TapTrackerCompleterRow,
  TapTrackerProgressRow,
} from '@/lib/adminCouponsTapTrackers'
import { sliceCouponsTapTrackersResult } from '@/lib/adminCouponsTapTrackers'
import { normalizeEventDateToMountainTime } from '@/lib/utils'

function mountainDay(value: string): string | null {
  const ymd = normalizeEventDateToMountainTime(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : null
}

function formatStartDate(ymd: string): string {
  const [year, month, day] = ymd.split('-').map(Number)
  if (!year || !month || !day) return ymd
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

/**
 * Confirmed visits on or after the first tap-tracker start at that brewery,
 * plus the daily counts that feed the tap-tracker chart.
 */
function breweryVisitStats(
  visits: BreweryVisitsResult,
  breweryId: string | 'all',
  starts: FirstTapTrackerStart[],
): { confirmed: number; dayCounts: Map<string, number>; startedOn: string | null } {
  const startByBrewery = new Map(starts.map((row) => [row.breweryId, row.startedOn]))
  const rows = visits.filterRows
    ? breweryId === 'all'
      ? visits.filterRows
      : visits.filterRows.filter((row) => row.breweryId === breweryId)
    : null
  const startedOn = breweryId === 'all' ? null : (startByBrewery.get(breweryId) ?? null)
  if (!rows) {
    return { confirmed: 0, dayCounts: new Map(), startedOn }
  }
  const counted: string[] = []
  for (const row of rows) {
    if (!row.confirmed) continue
    const start = startByBrewery.get(row.breweryId)
    if (!start) continue
    const ymd = mountainDay(row.visitedAt)
    if (!ymd || ymd < start) continue
    counted.push(row.visitedAt)
  }
  return {
    confirmed: counted.length,
    dayCounts: countByMountainDay(counted),
    startedOn,
  }
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div
      className="rounded-lg border p-4"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surfaceLight }}
    >
      <p
        className="text-xs font-semibold uppercase tracking-wide mb-1"
        style={{ color: Colors.textSecondary }}
      >
        {label}
      </p>
      <p
        className="text-2xl font-bold tabular-nums"
        style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
      >
        {value}
      </p>
      {hint ? (
        <p className="text-[11px] mt-1 leading-snug" style={{ color: Colors.textMuted }}>
          {hint}
        </p>
      ) : null}
    </div>
  )
}

function formatWhen(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-US', {
    timeZone: 'America/Denver',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function StatusPill({ status }: { status: string }) {
  const tone =
    status === 'redeemed' || status === 'rewarded'
      ? Colors.success
      : status === 'active' || status === 'ready'
        ? Colors.primaryDark
        : status === 'expired' || status === 'closed' || status === 'void'
          ? Colors.textMuted
          : Colors.textSecondary

  return (
    <span
      className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
      style={{
        backgroundColor: `${tone}18`,
        color: tone,
        border: `1px solid ${tone}44`,
      }}
    >
      {status}
    </span>
  )
}

function PersonCell({
  displayName,
  email,
  userId,
  deviceId,
}: {
  displayName: string | null
  email: string | null
  userId?: string | null
  deviceId?: string | null
}) {
  return (
    <div>
      <div
        className="font-semibold"
        style={{ color: Colors.textPrimary, fontFamily: 'var(--font-be-vietnam-pro)' }}
      >
        {displayName?.trim() || (userId ? 'No display name' : 'Guest device')}
      </div>
      {email ? (
        <div className="text-xs mt-0.5" style={{ color: Colors.textSecondary }}>
          {email}
        </div>
      ) : null}
      {userId ? (
        <div
          className="text-[11px] font-mono mt-1 break-all"
          style={{ color: Colors.textMuted }}
        >
          {userId}
        </div>
      ) : deviceId ? (
        <div
          className="text-[11px] font-mono mt-1 break-all"
          style={{ color: Colors.textMuted }}
        >
          device:{deviceId}
        </div>
      ) : null}
    </div>
  )
}

function ProgressBar({ counted, required }: { counted: number; required: number }) {
  const pct = required > 0 ? Math.min(100, Math.round((counted / required) * 100)) : 0
  return (
    <div className="min-w-[7rem]">
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="text-sm font-semibold tabular-nums" style={{ color: Colors.textDark }}>
          {counted}/{required}
        </span>
        <span className="text-[11px] tabular-nums" style={{ color: Colors.textMuted }}>
          {pct}%
        </span>
      </div>
      <div
        className="h-1.5 w-full rounded-full overflow-hidden"
        style={{ backgroundColor: Colors.surfaceLight }}
      >
        <div
          className="h-full rounded-full"
          style={{
            width: `${pct}%`,
            backgroundColor: pct >= 100 ? Colors.success : Colors.primaryDark,
          }}
        />
      </div>
    </div>
  )
}

function CompletersTable({
  rows,
  pendingKey,
  onDelete,
}: {
  rows: TapTrackerCompleterRow[]
  pendingKey: string | null
  onDelete?: (userId: string, label: string) => void
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm" style={{ color: Colors.textSecondary }}>
        No completed tap trackers yet (closed with full visits).
      </p>
    )
  }

  return (
    <div
      className="overflow-x-auto rounded-lg border"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <table className="w-full min-w-[820px] text-left text-sm">
        <thead>
          <tr style={{ backgroundColor: Colors.surfaceLight }}>
            {(['Person', 'Completed trackers', 'Breweries', 'Last completed'] as string[]).concat(onDelete ? [''] : []).map((h, i) => (
              <th
                key={h || `actions-${i}`}
                className="px-4 py-3 font-semibold"
                style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = `completer:${row.userId}`
            const who = row.displayName?.trim() || row.email || row.userId.slice(0, 8)
            return (
              <tr
                key={row.userId}
                className="border-t align-top"
                style={{ borderColor: Colors.dividerLight }}
              >
                <td className="px-4 py-3">
                  <PersonCell
                    displayName={row.displayName}
                    email={row.email}
                    userId={row.userId}
                  />
                </td>
                <td
                  className="px-4 py-3 tabular-nums font-semibold"
                  style={{ color: Colors.primaryDark }}
                >
                  {row.completedRuns}
                </td>
                <td className="px-4 py-3" style={{ color: Colors.textSecondary }}>
                  {row.breweryNames.join(', ')}
                </td>
                <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                  {formatWhen(row.lastCompletedAt)}
                </td>
                {onDelete ? (
                  <td className="px-4 py-3 text-right">
                    <AdminButton
                      variant="delete"
                      loading={pendingKey === key}
                      disabled={pendingKey != null && pendingKey !== key}
                      onClick={() => onDelete(row.userId, who)}
                    >
                      Delete
                    </AdminButton>
                  </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function CouponPeopleTable({
  rows,
  pendingKey,
  onDelete,
}: {
  rows: CouponUsagePersonRow[]
  pendingKey: string | null
  onDelete?: (userId: string, label: string, count: number) => void
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm" style={{ color: Colors.textSecondary }}>
        No users with coupons yet.
      </p>
    )
  }

  return (
    <div
      className="overflow-x-auto rounded-lg border"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <table className="w-full min-w-[820px] text-left text-sm">
        <thead>
          <tr style={{ backgroundColor: Colors.surfaceLight }}>
            {['Person', 'Awarded', 'Redeemed', 'Ready', 'Breweries', 'Last redeemed', ''].map(
              (h, i) => (
                <th
                  key={h || `actions-${i}`}
                  className="px-4 py-3 font-semibold"
                  style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
                >
                  {h}
                </th>
              )
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = `people:${row.userId}`
            const who = row.displayName?.trim() || row.email || row.userId.slice(0, 8)
            return (
              <tr
                key={row.userId}
                className="border-t align-top"
                style={{ borderColor: Colors.dividerLight }}
              >
                <td className="px-4 py-3">
                  <PersonCell
                    displayName={row.displayName}
                    email={row.email}
                    userId={row.userId}
                  />
                </td>
                <td className="px-4 py-3 tabular-nums" style={{ color: Colors.textDark }}>
                  {row.awardedCount}
                </td>
                <td
                  className="px-4 py-3 tabular-nums font-semibold"
                  style={{ color: Colors.primaryDark }}
                >
                  {row.redeemedCount}
                </td>
                <td className="px-4 py-3 tabular-nums" style={{ color: Colors.textSecondary }}>
                  {row.readyCount}
                </td>
                <td className="px-4 py-3" style={{ color: Colors.textSecondary }}>
                  {row.breweryNames.join(', ')}
                </td>
                <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                  {formatWhen(row.lastRedeemedAt)}
                </td>
                {onDelete ? (
                  <td className="px-4 py-3 text-right">
                  <AdminButton
                    variant="delete"
                    loading={pendingKey === key}
                    disabled={pendingKey != null && pendingKey !== key}
                    onClick={() => onDelete(row.userId, who, row.awardedCount)}
                  >
                    Delete
                  </AdminButton>
                </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function EnrollmentsTable({
  rows,
  pendingKey,
  onDelete,
}: {
  rows: PourEnrollmentRow[]
  pendingKey: string | null
  onDelete?: (enrollmentId: string, label: string) => void
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm" style={{ color: Colors.textSecondary }}>
        No pour-contest enrollments yet.
      </p>
    )
  }

  return (
    <div
      className="overflow-x-auto rounded-lg border max-h-[28rem] overflow-y-auto"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <table className="w-full min-w-[820px] text-left text-sm">
        <thead className="sticky top-0 z-10" style={{ backgroundColor: Colors.surfaceLight }}>
          <tr>
            {['Person', 'Brewery', 'Status', 'Opted in', 'Opted out', ''].map((h, i) => (
              <th
                key={h || `actions-${i}`}
                className="px-4 py-3 font-semibold"
                style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = `enrollment:${row.id}`
            const who = row.displayName?.trim() || row.email || row.userId.slice(0, 8)
            return (
              <tr
                key={row.id}
                className="border-t align-top"
                style={{ borderColor: Colors.dividerLight }}
              >
                <td className="px-4 py-3">
                  <PersonCell
                    displayName={row.displayName}
                    email={row.email}
                    userId={row.userId}
                  />
                </td>
                <td className="px-4 py-3" style={{ color: Colors.textDark }}>
                  {row.breweryName}
                </td>
                <td className="px-4 py-3">
                  <StatusPill status={row.active ? 'active' : 'void'} />
                </td>
                <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                  {formatWhen(row.optedInAt)}
                </td>
                <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                  {formatWhen(row.optedOutAt)}
                </td>
                {onDelete ? (
                  <td className="px-4 py-3 text-right">
                  <AdminButton
                    variant="delete"
                    loading={pendingKey === key}
                    disabled={pendingKey != null && pendingKey !== key}
                    onClick={() => onDelete(row.id, `${row.breweryName} · ${who}`)}
                  >
                    Delete
                  </AdminButton>
                </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function AwardsTable({
  rows,
  pendingKey,
  onDelete,
}: {
  rows: CouponAwardRow[]
  pendingKey: string | null
  onDelete?: (couponId: string, label: string) => void
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm" style={{ color: Colors.textSecondary }}>
        No coupon awards yet.
      </p>
    )
  }

  return (
    <div
      className="overflow-x-auto rounded-lg border max-h-[28rem] overflow-y-auto"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <table className="w-full min-w-[960px] text-left text-sm">
        <thead className="sticky top-0 z-10" style={{ backgroundColor: Colors.surfaceLight }}>
          <tr>
            {[
              'Person',
              'Brewery',
              'Offer',
              'Kind',
              'Status',
              'Source',
              'Awarded',
              'Redeemed',
              '',
            ].map((h, i) => (
              <th
                key={h || `actions-${i}`}
                className="px-4 py-3 font-semibold"
                style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = `coupon:${row.id}`
            const who =
              row.displayName?.trim() ||
              row.email ||
              (row.userId ? row.userId.slice(0, 8) : null) ||
              'guest'
            return (
              <tr
                key={row.id}
                className="border-t align-top"
                style={{ borderColor: Colors.dividerLight }}
              >
                <td className="px-4 py-3">
                  <PersonCell
                    displayName={row.displayName}
                    email={row.email}
                    userId={row.userId}
                    deviceId={row.deviceId}
                  />
                </td>
                <td className="px-4 py-3" style={{ color: Colors.textDark }}>
                  {row.breweryName}
                </td>
                <td className="px-4 py-3" style={{ color: Colors.textSecondary }}>
                  {row.offerLabel || '—'}
                </td>
                <td className="px-4 py-3" style={{ color: Colors.textSecondary }}>
                  {row.kind}
                </td>
                <td className="px-4 py-3">
                  <StatusPill status={row.status} />
                </td>
                <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                  {row.source}
                </td>
                <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                  {formatWhen(row.awardedAt)}
                </td>
                <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                  {formatWhen(row.redeemedAt)}
                </td>
                {onDelete ? (
                  <td className="px-4 py-3 text-right">
                  <AdminButton
                    variant="delete"
                    loading={pendingKey === key}
                    disabled={pendingKey != null && pendingKey !== key}
                    onClick={() =>
                      onDelete(row.id, `${row.offerLabel || row.kind} for ${who}`)
                    }
                  >
                    Delete
                  </AdminButton>
                </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function TapTrackersTable({
  rows,
  pendingKey,
  onDelete,
}: {
  rows: TapTrackerProgressRow[]
  pendingKey: string | null
  onDelete?: (runId: string, label: string) => void
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm" style={{ color: Colors.textSecondary }}>
        No tap tracker runs yet.
      </p>
    )
  }

  return (
    <div
      className="overflow-x-auto rounded-lg border max-h-[32rem] overflow-y-auto"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <table className="w-full min-w-[940px] text-left text-sm">
        <thead className="sticky top-0 z-10" style={{ backgroundColor: Colors.surfaceLight }}>
          <tr>
            {['Person', 'Brewery', 'Progress', 'Status', 'Started', 'Completed', ''].map(
              (h, i) => (
                <th
                  key={h || `actions-${i}`}
                  className="px-4 py-3 font-semibold"
                  style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
                >
                  {h}
                </th>
              )
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = `run:${row.runId}`
            const who =
              row.displayName?.trim() ||
              row.email ||
              row.userId.slice(0, 8)
            return (
              <tr
                key={row.runId}
                className="border-t align-top"
                style={{ borderColor: Colors.dividerLight }}
              >
                <td className="px-4 py-3">
                  <PersonCell
                    displayName={row.displayName}
                    email={row.email}
                    userId={row.userId}
                  />
                </td>
                <td className="px-4 py-3">
                  <div className="font-semibold" style={{ color: Colors.primaryDark }}>
                    {row.breweryName}
                  </div>
                  {row.couponAwarded ? (
                    <div
                      className="text-[11px] mt-1 font-semibold"
                      style={{ color: Colors.success }}
                    >
                      Coupon awarded (closed + full visits)
                    </div>
                  ) : null}
                  {row.couponPourCounted ? (
                    <div className="text-[11px] mt-1" style={{ color: Colors.textMuted }}>
                      Coupon pour counted
                    </div>
                  ) : null}
                  {row.closeReason ? (
                    <div className="text-[11px] mt-0.5" style={{ color: Colors.textMuted }}>
                      Closed: {row.closeReason}
                    </div>
                  ) : null}
                </td>
                <td className="px-4 py-3">
                  <ProgressBar counted={row.visitsCounted} required={row.visitsRequired} />
                </td>
                <td className="px-4 py-3">
                  <StatusPill status={row.status} />
                </td>
                <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                  {formatWhen(row.startedAt)}
                </td>
                <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                  {formatWhen(row.completedAt)}
                </td>
                {onDelete ? (
                  <td className="px-4 py-3 text-right">
                  <AdminButton
                    variant="delete"
                    loading={pendingKey === key}
                    disabled={pendingKey != null && pendingKey !== key}
                    onClick={() => onDelete(row.runId, `${row.breweryName} · ${who}`)}
                  >
                    Delete
                  </AdminButton>
                </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function CouponsTapTrackersSection({
  result,
  visits = emptyBreweryVisitsResult(),
  staffMode = false,
  staffBreweries = [],
}: {
  result: CouponsTapTrackersResult
  /** Same brewery-visit rows as the Brewery Visits tab, so the tally and line match. */
  visits?: BreweryVisitsResult
  /** Hide destructive admin tools; use staff location filter (defaults to All). */
  staffMode?: boolean
  /** Staff locations for the header Location control. */
  staffBreweries?: { id: string; name: string; location: string | null }[]
}) {
  const router = useRouter()
  const { error } = result
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [breweryFilter, setBreweryFilter] = useState<string>('all')

  const sliced = useMemo(
    () => sliceCouponsTapTrackersResult(result, breweryFilter === 'all' ? 'all' : breweryFilter),
    [breweryFilter, result]
  )
  const {
    summary,
    people,
    tapTrackerCompleters,
    recentAwards,
    tapTrackers,
    enrollments,
    tapTrackerLast90Days,
    couponsRedeemedLast90Days,
  } = sliced

  const visitStats = useMemo(
    () =>
      breweryVisitStats(
        visits,
        breweryFilter === 'all' ? 'all' : breweryFilter,
        result.firstTapTrackerStarts ?? [],
      ),
    [breweryFilter, result.firstTapTrackerStarts, visits],
  )
  const tapChart = useMemo(() => {
    const values = tapTrackerLast90Days.days.map((day) => visitStats.dayCounts.get(day.ymd) ?? 0)
    const redeemed = couponsRedeemedLast90Days.series.find((series) => series.key === 'redeemed')
    const redeemedValues = tapTrackerLast90Days.days.map((_, index) => redeemed?.values[index] ?? 0)
    return {
      ...tapTrackerLast90Days,
      series: [
        ...tapTrackerLast90Days.series.filter((series) => series.key !== 'visits' && series.key !== 'increments'),
        { key: 'visits', label: 'Confirmed visits', color: Colors.info, values },
        { key: 'redeemed', label: '$1 redeemed', color: '#B8860B', values: redeemedValues },
      ],
    }
  }, [couponsRedeemedLast90Days, tapTrackerLast90Days, visitStats])

  const breweryOptions = useMemo(() => {
    if (staffMode && staffBreweries.length > 0) {
      return staffBreweries
        .map((b) => ({
          id: b.id,
          name: b.location?.trim() ? `${b.name} · ${b.location.trim()}` : b.name,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    }
    const map = new Map<string, string>()
    for (const row of result.recentAwards) {
      if (row.breweryId) map.set(row.breweryId, row.breweryName || 'Unknown brewery')
    }
    for (const row of result.tapTrackers) {
      if (row.breweryId) map.set(row.breweryId, row.breweryName || 'Unknown brewery')
    }
    for (const row of result.enrollments) {
      if (row.breweryId) map.set(row.breweryId, row.breweryName || 'Unknown brewery')
    }
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  }, [result.enrollments, result.recentAwards, result.tapTrackers, staffBreweries, staffMode])

  const selectedBreweryName =
    breweryFilter === 'all'
      ? null
      : breweryOptions.find((option) => option.id === breweryFilter)?.name ?? null

  const filteredAwards = recentAwards
  const filteredTapTrackers = tapTrackers
  const filteredEnrollments = enrollments
  const filteredPeople = people
  const filteredCompleters = tapTrackerCompleters
  const redeemedPeople = filteredPeople.filter((p) => p.redeemedCount > 0)

  async function handleDeleteCoupon(couponId: string, label: string) {
    if (!window.confirm(`Delete coupon award “${label}”?`)) return
    setActionError(null)
    setPendingKey(`coupon:${couponId}`)
    try {
      const res = await deleteUserCoupon(couponId)
      setPendingKey(null)
      if (res.ok) router.refresh()
      else setActionError(res.error ?? 'Failed to delete coupon')
    } catch (err) {
      setPendingKey(null)
      setActionError(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  async function handleDeleteRun(runId: string, label: string) {
    if (!window.confirm(`Delete tap tracker run “${label}”?`)) return
    setActionError(null)
    setPendingKey(`run:${runId}`)
    try {
      const res = await deletePourContestRun(runId)
      setPendingKey(null)
      if (res.ok) router.refresh()
      else setActionError(res.error ?? 'Failed to delete tap tracker run')
    } catch (err) {
      setPendingKey(null)
      setActionError(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  async function handleDeleteCompleter(userId: string, label: string) {
    if (
      !window.confirm(
        `Delete all tap tracker runs and enrollments for “${label}”? This cannot be undone.`
      )
    ) {
      return
    }
    setActionError(null)
    setPendingKey(`completer:${userId}`)
    try {
      const res = await deleteUserTapTrackerByUserId(userId)
      setPendingKey(null)
      if (res.ok) router.refresh()
      else setActionError(res.error ?? 'Failed to delete tap tracker data')
    } catch (err) {
      setPendingKey(null)
      setActionError(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  async function handleDeletePersonCoupons(userId: string, label: string, count: number) {
    if (
      !window.confirm(
        `Delete all ${count} coupon award(s)/redemption(s) for “${label}”? This cannot be undone.`
      )
    ) {
      return
    }
    setActionError(null)
    setPendingKey(`people:${userId}`)
    try {
      const res = await deleteUserCouponsByUserId(userId)
      setPendingKey(null)
      if (res.ok) router.refresh()
      else setActionError(res.error ?? 'Failed to delete coupons')
    } catch (err) {
      setPendingKey(null)
      setActionError(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  async function handleDeleteEnrollment(enrollmentId: string, label: string) {
    if (
      !window.confirm(
        `Delete enrollment “${label}”? Related tap tracker runs for this enrollment are also removed.`
      )
    ) {
      return
    }
    setActionError(null)
    setPendingKey(`enrollment:${enrollmentId}`)
    try {
      const res = await deleteUserPourEnrollment(enrollmentId)
      setPendingKey(null)
      if (res.ok) router.refresh()
      else setActionError(res.error ?? 'Failed to delete enrollment')
    } catch (err) {
      setPendingKey(null)
      setActionError(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const locationSelect =
    breweryOptions.length > 0 ? (
      <label className="flex flex-col items-stretch sm:items-end gap-1 shrink-0">
        <span
          className="text-xs font-semibold uppercase tracking-wide"
          style={{ color: Colors.textSecondary }}
        >
          Location
        </span>
        <select
          id="coupons-tap-brewery-filter"
          value={breweryFilter}
          onChange={(event) => setBreweryFilter(event.target.value)}
          className="w-full sm:w-72 rounded-md border px-3 py-2 text-sm"
          style={{
            borderColor: Colors.border,
            backgroundColor: Colors.surface,
            color: Colors.textPrimary,
            fontFamily: 'var(--font-be-vietnam-pro)',
          }}
        >
          <option value="all">{staffMode ? 'All locations' : 'All breweries'}</option>
          {breweryOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
      </label>
    ) : null

  return (
    <section className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2
            className="text-2xl font-bold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Tap Tracker
          </h2>
          <p className="mt-1 text-sm max-w-3xl" style={{ color: Colors.textSecondary }}>
            {staffMode
              ? breweryFilter === 'all'
                ? 'Completions and coupon redemptions across your locations.'
                : 'Completions and coupon redemptions for this location.'
              : 'Usage is based on completed tap trackers. Every row has Delete. Person rows remove that user’s related records.'}
          </p>
        </div>
        {staffMode ? locationSelect : null}
      </div>

      {!staffMode ? (
        <div
          className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between rounded-lg border px-4 py-3"
          style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surfaceLight }}
        >
          <div className="min-w-0">
            <p
              className="text-xs font-semibold uppercase tracking-wide mb-1"
              style={{ color: Colors.textSecondary }}
            >
              Filter by brewery
            </p>
            <p className="text-[11px] leading-snug" style={{ color: Colors.textMuted }}>
              Totals, charts, and tables update for the selected brewery.
            </p>
          </div>
          {locationSelect}
        </div>
      ) : null}

      {actionError ? (
        <div
          className="rounded-lg border px-4 py-3 text-sm"
          style={{ borderColor: Colors.error, backgroundColor: '#FEE2E2', color: Colors.error }}
        >
          {actionError}
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="ml-2 underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {error ? (
        <div
          className="rounded-lg border px-4 py-3 text-sm"
          style={{ borderColor: Colors.error, backgroundColor: '#FEE2E2', color: Colors.error }}
        >
          Failed to load coupons / tap trackers: {error}
        </div>
      ) : null}

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        <StatCard
          label="Confirmed Visits"
          value={visitStats.confirmed.toLocaleString()}
          hint={
            breweryFilter === 'all'
              ? "Since each brewery's first tap tracker"
              : visitStats.startedOn
                ? `Since ${formatStartDate(visitStats.startedOn)}`
                : 'No tap tracker started yet'
          }
        />
        <StatCard
          label="Free beers given"
          value={summary.completedTapTrackersCouponAwarded.toLocaleString()}
          hint="Completed tap trackers"
        />
        <StatCard
          label="People completed"
          value={summary.uniqueUsersTapTrackerCouponAwarded.toLocaleString()}
          hint="Unique people who finished"
        />
        <StatCard
          label="In Progress"
          value={summary.tapTrackersInProgress.toLocaleString()}
          hint="Active trackers at 0–3 visits"
        />
        <StatCard
          label="$1 coupons redeemed"
          value={summary.oneDollarCouponsRedeemed.toLocaleString()}
          hint="Starter $1-off redemptions"
        />
        <StatCard
          label="People started"
          value={summary.uniqueUsersStarted.toLocaleString()}
          hint="Unique users with any tap tracker"
        />
        <StatCard
          label="At 0 visits"
          value={summary.trackersAt0Visits.toLocaleString()}
          hint="Active trackers with 0 visits"
        />
        <StatCard
          label="At 1 visit"
          value={summary.trackersAt1Visit.toLocaleString()}
          hint="Active trackers with 1 visit"
        />
        <StatCard
          label="At 2 visits"
          value={summary.trackersAt2Visits.toLocaleString()}
          hint="Active trackers with 2 visits"
        />
        <StatCard
          label="At 3 visits"
          value={summary.trackersAt3Visits.toLocaleString()}
          hint="Active trackers with 3 visits"
        />
      </div>

      <AdminLineChart
        title="Tap trackers · last 90 days"
        subtitle="Started, completed, confirmed visits since the first tap tracker, and $1 coupons redeemed by day in Mountain Time. Hover a day for exact counts."
        model={tapChart}
      />

      {summary.guestDeviceCoupons > 0 ? (
        <p className="text-xs" style={{ color: Colors.textMuted }}>
          {summary.guestDeviceCoupons.toLocaleString()} coupon
          {summary.guestDeviceCoupons === 1 ? '' : 's'} tied to a guest device (no profile yet).
        </p>
      ) : null}

      <div className="space-y-3">
        <div>
          <h3
            className="text-lg font-semibold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            People who completed a tap tracker
          </h3>
          <p className="text-sm" style={{ color: Colors.textSecondary }}>
            {filteredCompleters.length.toLocaleString()} people with at least one closed run at
            full visits (coupon awarded)
            {selectedBreweryName ? ` at ${selectedBreweryName}` : ''}.
          </p>
        </div>
        <CompletersTable
          rows={filteredCompleters}
          pendingKey={pendingKey}
          onDelete={staffMode ? undefined : handleDeleteCompleter}
        />
      </div>

      <div className="space-y-3">
        <div>
          <h3
            className="text-lg font-semibold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Tap tracker progress
          </h3>
          <p className="text-sm" style={{ color: Colors.textSecondary }}>
            {filteredTapTrackers.length.toLocaleString()} pour-contest run
            {filteredTapTrackers.length === 1 ? '' : 's'}
            {selectedBreweryName ? ` at ${selectedBreweryName}` : ' by person and brewery'}.
            Completed (coupon awarded) listed first.
          </p>
        </div>
        <TapTrackersTable
          rows={filteredTapTrackers}
          pendingKey={pendingKey}
          onDelete={staffMode ? undefined : handleDeleteRun}
        />
      </div>

      <div className="space-y-3">
        <div>
          <h3
            className="text-lg font-semibold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Enrollments
          </h3>
          <p className="text-sm" style={{ color: Colors.textSecondary }}>
            {filteredEnrollments.length.toLocaleString()} pour-contest enrollment
            {filteredEnrollments.length === 1 ? '' : 's'}
            {selectedBreweryName ? ` at ${selectedBreweryName}` : ''} (
            {filteredEnrollments.filter((row) => row.active).length.toLocaleString()} active).
            Deleting an enrollment also removes its runs.
          </p>
        </div>
        <EnrollmentsTable
          rows={filteredEnrollments}
          pendingKey={pendingKey}
          onDelete={staffMode ? undefined : handleDeleteEnrollment}
        />
      </div>

      <div className="space-y-3">
        <div>
          <h3
            className="text-lg font-semibold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Coupon redemptions (supporting)
          </h3>
          <p className="text-sm" style={{ color: Colors.textSecondary }}>
            {redeemedPeople.length.toLocaleString()} people with a{' '}
            <code className="text-xs">user_coupons</code> redemption
            {filteredPeople.length !== redeemedPeople.length
              ? ` · ${filteredPeople.length.toLocaleString()} with any award`
              : ''}
            {selectedBreweryName ? ` · ${selectedBreweryName}` : ''}. Delete removes all coupons for
            that person.
          </p>
        </div>
        <CouponPeopleTable
          rows={redeemedPeople.length > 0 ? redeemedPeople : filteredPeople}
          pendingKey={pendingKey}
          onDelete={staffMode ? undefined : handleDeletePersonCoupons}
        />
      </div>

      <div className="space-y-3">
        <div>
          <h3
            className="text-lg font-semibold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Coupon awards
          </h3>
          <p className="text-sm" style={{ color: Colors.textSecondary }}>
            {filteredAwards.length.toLocaleString()} awards
            {selectedBreweryName ? ` at ${selectedBreweryName}` : ' (including guest devices)'}.
          </p>
        </div>
        <AwardsTable
          rows={filteredAwards}
          pendingKey={pendingKey}
          onDelete={staffMode ? undefined : handleDeleteCoupon}
        />
      </div>
    </section>
  )
}
