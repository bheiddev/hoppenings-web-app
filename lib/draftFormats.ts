/** Draft build modes + date-range helpers for the Social admin UI. */

export type DraftFormat = 'daily' | 'range' | 'weekend' | 'week'

const YMD = /^\d{4}-\d{2}-\d{2}$/

function toUtc(d: string): Date {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day))
}

function ymd(dt: Date): string {
  return dt.toISOString().slice(0, 10)
}

export function addDraftDays(d: string, n: number): string {
  const dt = toUtc(d)
  dt.setUTCDate(dt.getUTCDate() + n)
  return ymd(dt)
}

/** 0 = Sun … 6 = Sat (UTC on YYYY-MM-DD). */
function dow(d: string): number {
  return toUtc(d).getUTCDay()
}

function fmtShort(d: string): string {
  return toUtc(d).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  })
}

function monthDaySpan(first: string, last: string): string {
  const a = fmtShort(first)
  const bDay = String(toUtc(last).getUTCDate())
  if (first.slice(0, 7) === last.slice(0, 7)) return `${a}–${bDay}`
  return `${a} – ${fmtShort(last)}`
}

/** Inclusive YYYY-MM-DD list from start→end (max 31 days). */
export function datesBetween(start: string, end: string): string[] {
  if (!YMD.test(start) || !YMD.test(end)) return YMD.test(start) ? [start] : []
  let from = start
  let to = end
  if (from > to) [from, to] = [to, from]
  const out: string[] = []
  for (let d = from; d <= to; d = addDraftDays(d, 1)) {
    out.push(d)
    if (out.length >= 31) break
  }
  return out
}

/**
 * Stored format encoding:
 * - `daily` — single day at post_date
 * - `range:YYYY-MM-DD` — post_date through end (inclusive)
 * - legacy `weekend` / `week` — Fri–Sun / Mon–Thu from post_date
 */
export function parseStoredDraftFormat(raw: string | null | undefined): {
  kind: DraftFormat
  endDate: string | null
} {
  const v = (raw ?? '').trim().toLowerCase()
  if (v === 'weekend' || v === 'week' || v === 'daily') return { kind: v, endDate: null }
  if (v === 'range') return { kind: 'range', endDate: null }
  const m = /^range:(\d{4}-\d{2}-\d{2})$/.exec(v)
  if (m) return { kind: 'range', endDate: m[1] }
  return { kind: 'daily', endDate: null }
}

export function encodeDraftFormat(start: string, end: string): string {
  const dates = datesBetween(start, end)
  if (dates.length <= 1) return 'daily'
  return `range:${dates[dates.length - 1]}`
}

/** Snap legacy weekend/week anchors; daily/range keep the picked date. */
export function snapDraftDate(format: DraftFormat, date: string): string {
  if (!YMD.test(date)) return date
  if (format === 'daily' || format === 'range') return date

  const day = dow(date)
  if (format === 'weekend') {
    if (day === 5) return date
    if (day === 6) return addDraftDays(date, -1)
    if (day === 0) return addDraftDays(date, -2)
    return addDraftDays(date, 5 - day)
  }

  if (day === 1) return date
  if (day === 0) return addDraftDays(date, -6)
  return addDraftDays(date, 1 - day)
}

export function draftDatesFor(
  format: DraftFormat,
  anchor: string,
  endDate?: string | null,
): string[] {
  const start = snapDraftDate(format, anchor)
  if (format === 'daily') return [start]
  if (format === 'range') {
    const end = endDate && YMD.test(endDate) ? endDate : start
    return datesBetween(start, end)
  }
  if (format === 'weekend') return [start, addDraftDays(start, 1), addDraftDays(start, 2)]
  return [start, addDraftDays(start, 1), addDraftDays(start, 2), addDraftDays(start, 3)]
}

/** Dates for a stored social_posts.format + post_date. */
export function draftDatesFromStored(
  formatRaw: string | null | undefined,
  postDate: string,
): string[] {
  const { kind, endDate } = parseStoredDraftFormat(formatRaw)
  return draftDatesFor(kind, postDate, endDate ?? postDate)
}

/** Human range under the date pickers, e.g. "Fri–Sun · Nov 28–30". */
export function draftRangeLabel(
  format: DraftFormat,
  anchor: string,
  endDate?: string | null,
): string {
  const dates = draftDatesFor(format, anchor, endDate)
  if (dates.length === 1) {
    return toUtc(dates[0]).toLocaleDateString('en-US', {
      timeZone: 'UTC',
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    })
  }
  const span = monthDaySpan(dates[0], dates[dates.length - 1])
  if (format === 'weekend') return `Fri–Sun · ${span}`
  if (format === 'week') return `Mon–Thu · ${span}`
  return span
}

export function draftFormatLabel(format: string | null | undefined): string {
  const { kind, endDate } = parseStoredDraftFormat(format)
  if (kind === 'weekend') return 'Weekend'
  if (kind === 'week') return 'Week'
  if (kind === 'range') {
    if (endDate) return `thru ${fmtShort(endDate)}`
    return 'Range'
  }
  return 'Daily'
}

/** Long weekday header for day groupings in the Social admin lists. */
export function draftDayHeaderLabel(ymdDate: string): string {
  if (!YMD.test(ymdDate)) return ymdDate
  return toUtc(ymdDate).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  })
}
