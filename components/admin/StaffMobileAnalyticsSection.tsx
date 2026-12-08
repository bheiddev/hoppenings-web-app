'use client'

import type { BreweryMobileAnalyticsResult, BreakdownRow } from '@/lib/ga4'
import { useStaffTheme } from '@/components/admin/StaffTheme'

function StatCard({
  label,
  value,
  hint,
  colors,
}: {
  label: string
  value: string
  hint?: string
  colors: {
    divider: string
    surfaceLight: string
    textSecondary: string
    primaryDark: string
    textMuted: string
  }
}) {
  return (
    <div
      className="rounded-lg border p-4"
      style={{ borderColor: colors.divider, backgroundColor: colors.surfaceLight }}
    >
      <p
        className="text-xs font-semibold uppercase tracking-wide mb-1"
        style={{ color: colors.textSecondary }}
      >
        {label}
      </p>
      <p
        className="text-2xl font-bold tabular-nums"
        style={{ color: colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
      >
        {value}
      </p>
      {hint ? (
        <p className="text-[11px] mt-1 leading-snug" style={{ color: colors.textMuted }}>
          {hint}
        </p>
      ) : null}
    </div>
  )
}

function BreakdownTable({
  title,
  description,
  rows,
  emptyLabel,
  colors,
}: {
  title: string
  description: string
  rows: BreakdownRow[]
  emptyLabel: string
  colors: {
    divider: string
    surface: string
    surfaceLight: string
    primaryDark: string
    textMuted: string
    textSecondary: string
    textDark: string
  }
}) {
  return (
    <div
      className="rounded-lg border overflow-hidden"
      style={{ borderColor: colors.divider, backgroundColor: colors.surface }}
    >
      <div className="px-4 py-3 border-b" style={{ borderColor: colors.divider }}>
        <h3
          className="text-sm font-semibold"
          style={{ color: colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          {title}
        </h3>
        <p className="text-xs mt-0.5" style={{ color: colors.textMuted }}>
          {description}
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-sm" style={{ color: colors.textMuted }}>
          {emptyLabel}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ backgroundColor: colors.surfaceLight }}>
                <th className="text-left px-4 py-2 font-medium" style={{ color: colors.textSecondary }}>
                  Name
                </th>
                <th className="text-right px-4 py-2 font-medium" style={{ color: colors.textSecondary }}>
                  Events
                </th>
                <th className="text-right px-4 py-2 font-medium" style={{ color: colors.textSecondary }}>
                  Users
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr
                  key={`${row.value}::${i}`}
                  className="border-t"
                  style={{ borderColor: colors.divider }}
                >
                  <td className="px-4 py-2" style={{ color: colors.textDark }}>
                    {row.value}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums" style={{ color: colors.textDark }}>
                    {row.eventCount.toLocaleString()}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums" style={{ color: colors.textDark }}>
                    {row.activeUsers.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function friendlyEventLabel(name: string): string {
  switch (name) {
    case 'brewery_detail_view':
      return 'Brewery page views'
    case 'button_click':
      return 'In-app taps'
    case 'event_detail_view':
      return 'Event page views'
    case 'beer_release_view':
      return 'Beer release views'
    default:
      return name.replace(/_/g, ' ')
  }
}

function friendlyButtonLabel(name: string): string {
  switch (name) {
    case 'event_detail_view_brewery':
      return 'Opened event from brewery'
    case 'beer_release_card_click':
      return 'Tapped beer release card'
    default:
      return name.replace(/_/g, ' ')
  }
}

export function StaffMobileAnalyticsSection({
  result,
}: {
  result: BreweryMobileAnalyticsResult | null
}) {
  const { colors } = useStaffTheme()

  if (!result) {
    return (
      <p className="text-sm" style={{ color: colors.textMuted }}>
        Loading mobile analytics…
      </p>
    )
  }

  if (!result.ok) {
    return (
      <div
        className="rounded-lg border p-4"
        style={{ borderColor: colors.divider, backgroundColor: colors.surface }}
      >
        <p className="text-sm" style={{ color: colors.error }}>
          {result.error}
        </p>
      </div>
    )
  }

  const { data } = result
  const totalEvents = data.eventCount ?? data.buttonClicks
  const ga4Rows = (data.ga4Events ?? [])
    .filter((r) => r.value !== '(not set)')
    .map((r) => ({ ...r, value: friendlyEventLabel(r.value) }))
  const buttonRows = (data.buttonNames ?? data.eventNames ?? [])
    .filter((r) => r.value !== '(not set)')
    .map((r) => ({ ...r, value: friendlyButtonLabel(r.value) }))
  const eventTitleRows = (data.eventTitles ?? []).filter((r) => r.value !== '(not set)')
  const beerRows = (data.beerReleases ?? []).filter((r) => r.value !== '(not set)')

  return (
    <section className="space-y-6">
      <div>
        <h2
          className="text-2xl font-bold"
          style={{ color: colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          Mobile App Analytics
        </h2>
        <p className="mt-1 text-sm max-w-3xl" style={{ color: colors.textSecondary }}>
          How people engage with <strong>{data.breweryName}</strong> in the Hoppenings app ·{' '}
          {data.rangeLabel}
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard label="Events" value={totalEvents.toLocaleString()} colors={colors} />
        <StatCard label="Users" value={data.users.toLocaleString()} colors={colors} />
      </div>

      {totalEvents === 0 ? (
        <p className="text-sm" style={{ color: colors.textMuted }}>
          No matched app activity in {data.rangeLabel.toLowerCase()} for this brewery name
          filter.
        </p>
      ) : null}

      <BreakdownTable
        title="By activity"
        description="Brewery, event, and release views plus in-app taps tied to this brewery"
        rows={ga4Rows}
        emptyLabel="No app activity for this location yet."
        colors={colors}
      />
      <BreakdownTable
        title="Events opened"
        description="Event pages people opened"
        rows={eventTitleRows}
        emptyLabel="No event opens yet."
        colors={colors}
      />
      <BreakdownTable
        title="Beer releases viewed"
        description="Release pages people opened"
        rows={beerRows}
        emptyLabel="No beer release views yet."
        colors={colors}
      />
      {buttonRows.length > 0 ? (
        <BreakdownTable
          title="In-app taps"
          description="Buttons tapped on screens that include this brewery"
          rows={buttonRows}
          emptyLabel="No in-app taps yet."
          colors={colors}
        />
      ) : null}
      <BreakdownTable
        title="Daily activity"
        description="Engagement by day"
        rows={data.dates}
        emptyLabel="No daily activity yet."
        colors={colors}
      />
    </section>
  )
}
