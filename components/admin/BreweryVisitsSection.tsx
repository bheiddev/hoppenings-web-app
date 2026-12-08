'use client'

import { useMemo, useState } from 'react'
import { AdminLineChart } from '@/components/admin/AdminLineChart'
import { Colors } from '@/lib/colors'
import {
  sliceBreweryVisitsResult,
  type BreweryVisitBreweryRow,
  type BreweryVisitDayRow,
  type BreweryVisitPersonRow,
  type BreweryVisitRecentRow,
  type BreweryVisitsResult,
} from '@/lib/adminBreweryVisits'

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

function PersonCell({
  displayName,
  email,
  userId,
  staffMode = false,
}: {
  displayName: string | null
  email: string | null
  userId: string
  staffMode?: boolean
}) {
  return (
    <div>
      <div
        className="font-semibold"
        style={{ color: Colors.textPrimary, fontFamily: 'var(--font-be-vietnam-pro)' }}
      >
        {displayName?.trim() || (staffMode ? 'Guest' : 'No display name')}
      </div>
      {!staffMode && email ? (
        <div className="text-xs mt-0.5" style={{ color: Colors.textSecondary }}>
          {email}
        </div>
      ) : null}
      {!staffMode ? (
        <div className="text-[11px] font-mono mt-1 break-all" style={{ color: Colors.textMuted }}>
          {userId}
        </div>
      ) : null}
    </div>
  )
}

function ConfirmedPill({ confirmed }: { confirmed: boolean }) {
  const tone = confirmed ? Colors.success : Colors.textMuted
  return (
    <span
      className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
      style={{
        backgroundColor: `${tone}18`,
        color: tone,
        border: `1px solid ${tone}44`,
      }}
    >
      {confirmed ? 'confirmed' : 'pending'}
    </span>
  )
}

function PeopleTable({
  rows,
  staffMode = false,
}: {
  rows: BreweryVisitPersonRow[]
  staffMode?: boolean
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm" style={{ color: Colors.textSecondary }}>
        No brewery visits logged yet.
      </p>
    )
  }

  const headers = staffMode
    ? ['Person', 'Visits', 'Last visit']
    : ['Person', 'Visits', 'Confirmed', 'Breweries', 'Top breweries', 'Last visit']

  return (
    <div
      className="overflow-x-auto rounded-lg border max-h-[36rem] overflow-y-auto"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <table className={`w-full text-left text-sm ${staffMode ? 'min-w-[480px]' : 'min-w-[900px]'}`}>
        <thead className="sticky top-0 z-10" style={{ backgroundColor: Colors.surfaceLight }}>
          <tr>
            {headers.map((h) => (
              <th
                key={h}
                className="px-4 py-3 font-semibold"
                style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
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
                  staffMode={staffMode}
                />
              </td>
              <td
                className="px-4 py-3 tabular-nums font-semibold"
                style={{ color: Colors.primaryDark }}
              >
                {row.totalVisits}
              </td>
              {!staffMode ? (
                <>
                  <td className="px-4 py-3 tabular-nums" style={{ color: Colors.textDark }}>
                    {row.confirmedVisits}
                  </td>
                  <td className="px-4 py-3 tabular-nums" style={{ color: Colors.textSecondary }}>
                    {row.uniqueBreweries}
                  </td>
                  <td className="px-4 py-3" style={{ color: Colors.textSecondary }}>
                    {row.breweryBreakdown
                      .slice(0, 5)
                      .map((b) => `${b.breweryName} (${b.count})`)
                      .join(', ')}
                    {row.breweryBreakdown.length > 5
                      ? ` · +${row.breweryBreakdown.length - 5} more`
                      : ''}
                  </td>
                </>
              ) : null}
              <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                {formatWhen(row.lastVisitedAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DaysTable({
  rows,
  staffMode = false,
}: {
  rows: BreweryVisitDayRow[]
  staffMode?: boolean
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm" style={{ color: Colors.textSecondary }}>
        No daily visit activity yet.
      </p>
    )
  }

  const headers = staffMode
    ? ['Day', 'Visits', 'People']
    : ['Day', 'Visits', 'Confirmed', 'People', 'Breweries']

  return (
    <div
      className="overflow-x-auto rounded-lg border max-h-[28rem] overflow-y-auto"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <table className={`w-full text-left text-sm ${staffMode ? 'min-w-[400px]' : 'min-w-[640px]'}`}>
        <thead className="sticky top-0 z-10" style={{ backgroundColor: Colors.surfaceLight }}>
          <tr>
            {headers.map((h) => (
              <th
                key={h}
                className="px-4 py-3 font-semibold"
                style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.ymd}
              className="border-t align-top"
              style={{ borderColor: Colors.dividerLight }}
            >
              <td className="px-4 py-3 font-semibold" style={{ color: Colors.textDark }}>
                {row.dateLabel}
              </td>
              <td
                className="px-4 py-3 tabular-nums font-semibold"
                style={{ color: Colors.primaryDark }}
              >
                {row.totalVisits}
              </td>
              {!staffMode ? (
                <td className="px-4 py-3 tabular-nums" style={{ color: Colors.textDark }}>
                  {row.confirmedVisits}
                </td>
              ) : null}
              <td className="px-4 py-3 tabular-nums" style={{ color: Colors.textSecondary }}>
                {row.uniqueUsers}
              </td>
              {!staffMode ? (
                <td className="px-4 py-3 tabular-nums" style={{ color: Colors.textSecondary }}>
                  {row.uniqueBreweries}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function BreweriesTable({ rows }: { rows: BreweryVisitBreweryRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="text-sm" style={{ color: Colors.textSecondary }}>
        No brewery visit totals yet.
      </p>
    )
  }

  return (
    <div
      className="overflow-x-auto rounded-lg border max-h-[28rem] overflow-y-auto"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="sticky top-0 z-10" style={{ backgroundColor: Colors.surfaceLight }}>
          <tr>
            {['Brewery', 'Visits', 'Confirmed', 'People'].map((h) => (
              <th
                key={h}
                className="px-4 py-3 font-semibold"
                style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.breweryId}
              className="border-t align-top"
              style={{ borderColor: Colors.dividerLight }}
            >
              <td className="px-4 py-3 font-semibold" style={{ color: Colors.textDark }}>
                {row.breweryName}
              </td>
              <td
                className="px-4 py-3 tabular-nums font-semibold"
                style={{ color: Colors.primaryDark }}
              >
                {row.totalVisits}
              </td>
              <td className="px-4 py-3 tabular-nums" style={{ color: Colors.textDark }}>
                {row.confirmedVisits}
              </td>
              <td className="px-4 py-3 tabular-nums" style={{ color: Colors.textSecondary }}>
                {row.uniqueUsers}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function RecentTable({
  rows,
  staffMode = false,
}: {
  rows: BreweryVisitRecentRow[]
  staffMode?: boolean
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm" style={{ color: Colors.textSecondary }}>
        No recent visits.
      </p>
    )
  }

  const headers = staffMode
    ? ['When', 'Person']
    : ['When', 'Person', 'Brewery', 'Status', 'Source']

  return (
    <div
      className="overflow-x-auto rounded-lg border max-h-[28rem] overflow-y-auto"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <table className={`w-full text-left text-sm ${staffMode ? 'min-w-[360px]' : 'min-w-[860px]'}`}>
        <thead className="sticky top-0 z-10" style={{ backgroundColor: Colors.surfaceLight }}>
          <tr>
            {headers.map((h) => (
              <th
                key={h}
                className="px-4 py-3 font-semibold"
                style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              className="border-t align-top"
              style={{ borderColor: Colors.dividerLight }}
            >
              <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                {formatWhen(row.visitedAt)}
              </td>
              <td className="px-4 py-3">
                <PersonCell
                  displayName={row.displayName}
                  email={row.email}
                  userId={row.userId}
                  staffMode={staffMode}
                />
              </td>
              {!staffMode ? (
                <>
                  <td className="px-4 py-3" style={{ color: Colors.textDark }}>
                    {row.breweryName}
                  </td>
                  <td className="px-4 py-3">
                    <ConfirmedPill confirmed={row.confirmed} />
                  </td>
                  <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                    {row.source || '—'}
                  </td>
                </>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function BreweryVisitsSection({
  result,
  staffMode = false,
  staffBreweries = [],
}: {
  result: BreweryVisitsResult
  /** Brewery staff: customer-facing copy, hide IDs/emails, skip cross-brewery table. */
  staffMode?: boolean
  staffBreweries?: { id: string; name: string; location: string | null }[]
}) {
  const [locationFilter, setLocationFilter] = useState<string>('all')
  const sliced = useMemo(() => {
    if (!staffMode) {
      return {
        summary: result.summary,
        people: result.people,
        byDay: result.byDay,
        recent: result.recent,
        last90Days: result.last90Days,
      }
    }
    return sliceBreweryVisitsResult(result, locationFilter === 'all' ? 'all' : locationFilter)
  }, [locationFilter, result, staffMode])

  const { summary, people, byDay, recent, last90Days } = sliced
  const { byBrewery, error } = result

  const chartModel = staffMode
    ? {
        ...last90Days,
        series: last90Days.series.filter((s) => s.key === 'confirmed'),
      }
    : last90Days

  const locationOptions = useMemo(
    () =>
      staffBreweries
        .map((b) => ({
          id: b.id,
          name: b.location?.trim() ? `${b.name} · ${b.location.trim()}` : b.name,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [staffBreweries],
  )

  return (
    <section className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2
            className="text-2xl font-bold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Brewery Visits
          </h2>
          <p className="mt-1 text-sm max-w-3xl" style={{ color: Colors.textSecondary }}>
            {staffMode
              ? locationFilter === 'all'
                ? 'Confirmed check-ins across your locations · day-over-day in Mountain Time.'
                : 'Confirmed check-ins at this location · day-over-day in Mountain Time.'
              : 'Check-ins from brewery_visits. People are sorted by total visits. Days use Mountain Time.'}
          </p>
        </div>
        {staffMode && locationOptions.length > 0 ? (
          <label className="flex flex-col items-stretch sm:items-end gap-1 shrink-0">
            <span
              className="text-xs font-semibold uppercase tracking-wide"
              style={{ color: Colors.textSecondary }}
            >
              Location
            </span>
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="w-full sm:w-72 rounded-md border px-3 py-2 text-sm"
              style={{
                borderColor: Colors.border,
                backgroundColor: Colors.surface,
                color: Colors.textPrimary,
                fontFamily: 'var(--font-be-vietnam-pro)',
              }}
            >
              <option value="all">All locations</option>
              {locationOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {error ? (
        <div
          className="rounded-lg border px-4 py-3 text-sm"
          style={{ borderColor: Colors.error, backgroundColor: '#FEE2E2', color: Colors.error }}
        >
          Failed to load brewery visits: {error}
        </div>
      ) : null}

      <div
        className={`grid grid-cols-2 gap-3 ${
          staffMode ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-3 xl:grid-cols-6'
        }`}
      >
        <StatCard
          label={staffMode ? 'Confirmed visits' : 'Total visits'}
          value={summary.totalVisits.toLocaleString()}
        />
        {!staffMode ? (
          <StatCard
            label="Confirmed"
            value={summary.confirmedVisits.toLocaleString()}
            hint={`${summary.totalVisits - summary.confirmedVisits} pending`}
          />
        ) : null}
        <StatCard label="People" value={summary.uniqueUsers.toLocaleString()} />
        {!staffMode ? (
          <StatCard label="Breweries" value={summary.uniqueBreweries.toLocaleString()} />
        ) : null}
        <StatCard
          label="Today"
          value={summary.visitsToday.toLocaleString()}
          hint={staffMode ? undefined : `${summary.confirmedToday} confirmed`}
        />
        <StatCard
          label="Avg / person"
          value={
            summary.uniqueUsers > 0
              ? (summary.totalVisits / summary.uniqueUsers).toFixed(1)
              : '0'
          }
        />
      </div>

      <AdminLineChart
        title="Visits · last 90 days"
        subtitle={
          staffMode
            ? 'Confirmed check-ins by day in Mountain Time. Hover a day for exact counts.'
            : 'Day-over-day check-ins in Mountain Time. Hover a day for exact counts.'
        }
        model={chartModel}
      />

      <div className="space-y-3">
        <div>
          <h3
            className="text-lg font-semibold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Visits by day
          </h3>
          <p className="text-sm" style={{ color: Colors.textSecondary }}>
            {byDay.length.toLocaleString()} days with activity (newest first).
          </p>
        </div>
        <DaysTable rows={byDay} staffMode={staffMode} />
      </div>

      <div className="space-y-3">
        <div>
          <h3
            className="text-lg font-semibold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            People by visit count
          </h3>
          <p className="text-sm" style={{ color: Colors.textSecondary }}>
            {people.length.toLocaleString()} people · sorted by most visits.
          </p>
        </div>
        <PeopleTable rows={people} staffMode={staffMode} />
      </div>

      {!staffMode ? (
        <div className="space-y-3">
          <div>
            <h3
              className="text-lg font-semibold"
              style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
            >
              Visits by brewery
            </h3>
            <p className="text-sm" style={{ color: Colors.textSecondary }}>
              {byBrewery.length.toLocaleString()} breweries · sorted by visit count.
            </p>
          </div>
          <BreweriesTable rows={byBrewery} />
        </div>
      ) : null}

      <div className="space-y-3">
        <div>
          <h3
            className="text-lg font-semibold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Recent visits
          </h3>
          <p className="text-sm" style={{ color: Colors.textSecondary }}>
            Latest {recent.length.toLocaleString()} individual check-ins.
          </p>
        </div>
        <RecentTable rows={recent} staffMode={staffMode} />
      </div>
    </section>
  )
}
