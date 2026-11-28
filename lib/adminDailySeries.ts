/**
 * Shared helpers for admin day-over-day series (Mountain Time).
 */

import {
  addDaysToDateString,
  formatEventDateShort,
  getTodayMountainDateString,
  normalizeEventDateToMountainTime,
} from '@/lib/utils'

export const ADMIN_CHART_DAYS = 90

export type DailyPoint = {
  ymd: string
  dateLabel: string
  /** Short axis tick, e.g. "Nov 12". */
  tickLabel: string
}

export type DailySeries = {
  key: string
  label: string
  color: string
  values: number[]
}

export type DailyChartModel = {
  days: DailyPoint[]
  series: DailySeries[]
}

/** Inclusive Mountain calendar range ending today, oldest → newest. */
export function mountainDayWindow(dayCount = ADMIN_CHART_DAYS): string[] {
  const today = getTodayMountainDateString()
  const start = addDaysToDateString(today, -(dayCount - 1))
  return Array.from({ length: dayCount }, (_, i) => addDaysToDateString(start, i))
}

function tickLabel(ymd: string): string {
  const [year, month, day] = ymd.split('-').map(Number)
  const date = new Date(
    `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T12:00:00`
  )
  return date.toLocaleDateString('en-US', {
    timeZone: 'America/Denver',
    month: 'short',
    day: 'numeric',
  })
}

export function dailyPointsForWindow(ymds: string[]): DailyPoint[] {
  return ymds.map((ymd) => ({
    ymd,
    dateLabel: formatEventDateShort(ymd),
    tickLabel: tickLabel(ymd),
  }))
}

/** Count ISO timestamps into Mountain YYYY-MM-DD buckets. */
export function countByMountainDay(timestamps: (string | null | undefined)[]): Map<string, number> {
  const map = new Map<string, number>()
  for (const ts of timestamps) {
    if (!ts) continue
    const ymd = normalizeEventDateToMountainTime(ts)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue
    map.set(ymd, (map.get(ymd) ?? 0) + 1)
  }
  return map
}

export function valuesForDays(ymds: string[], counts: Map<string, number>): number[] {
  return ymds.map((ymd) => counts.get(ymd) ?? 0)
}

export function buildDailyChart(
  seriesDefs: { key: string; label: string; color: string; counts: Map<string, number> }[],
  dayCount = ADMIN_CHART_DAYS
): DailyChartModel {
  const ymds = mountainDayWindow(dayCount)
  return {
    days: dailyPointsForWindow(ymds),
    series: seriesDefs.map((s) => ({
      key: s.key,
      label: s.label,
      color: s.color,
      values: valuesForDays(ymds, s.counts),
    })),
  }
}
