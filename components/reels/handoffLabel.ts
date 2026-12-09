import { dayPrefix } from '../../supabase/functions/_shared/draftRange'
import { DAYPART_META, daypartOf, type DaypartId } from './shared/slides'
import type { ReelSpec } from './SlideScene'

function daypartFromSpec(spec: ReelSpec): DaypartId | null {
  if (spec.kind === 'featured') return daypartOf(spec.item)
  if (spec.kind === 'chapter') return spec.daypart
  return null
}

/** Weekday already prefixed on multi-day time labels ("Thu · 6 PM"), else the item date. */
function weekdayOf(spec: ReelSpec, multiDay: boolean): string | null {
  if (spec.kind !== 'featured') return null
  const fromTime = spec.item.time?.trim().match(/^([A-Za-z]{3})\s*·/)
  if (fromTime) return fromTime[1]
  if (!multiDay) return null
  const ymd = spec.item.sort_date?.slice(0, 10)
  if (ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd)) return dayPrefix(ymd)
  return null
}

/** True when the reel covers more than one calendar day. */
export function reelSpansMultipleDays(specs: ReelSpec[]): boolean {
  const dates = new Set<string>()
  for (const spec of specs) {
    if (spec.kind !== 'featured') continue
    if (/^[A-Za-z]{3}\s*·/.test(spec.item.time?.trim() ?? '')) return true
    const ymd = spec.item.sort_date?.slice(0, 10)
    if (ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd)) dates.add(ymd)
  }
  return dates.size > 1
}

const FULL_WEEKDAY: Record<string, string> = {
  sun: 'Sunday',
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
}

function weekdayLabel(short: string): string {
  return FULL_WEEKDAY[short.slice(0, 3).toLowerCase()] ?? short
}

/**
 * Yellow Next-blade copy for the cut into `next`.
 * A single day announces the time of day ("Tonight", "Day start", …).
 * A date range announces only the weekday ("Friday") when the day changes.
 */
export function handoffLabelForTransition(
  current: ReelSpec,
  next: ReelSpec,
  multiDay = false,
): string {
  if (next.kind === 'chapter') return next.title

  const nextPart = daypartFromSpec(next)
  if (nextPart) {
    const curPart = daypartFromSpec(current)
    const nextDay = weekdayOf(next, multiDay)
    const curDay = weekdayOf(current, multiDay)
    const partChanged = curPart !== nextPart
    const dayChanged = Boolean(nextDay && nextDay !== curDay)
    if (nextDay && dayChanged) return weekdayLabel(nextDay)
    if (partChanged && !nextDay) return DAYPART_META[nextPart].title
  }

  if (next.kind === 'promo') {
    return next.variant === 'tap_tracker' ? 'Free Beer?' : 'Get the app'
  }

  return 'Next'
}
