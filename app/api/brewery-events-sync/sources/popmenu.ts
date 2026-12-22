/**
 * popmenu — PopMenu GraphQL event calendar crawler.
 *
 * PopMenu is a restaurant platform used by some breweries. Events are served via a
 * GraphQL endpoint. Recurring events are returned as definitions (with day-of-week flags)
 * and must be expanded into concrete upcoming dates.
 *
 * Required config:
 *   - siteBase:   e.g. "https://coloradosprings.voodoobrewery.com"
 *   - sectionId:  the CustomPageSection ID for the events widget (from network inspection)
 *   - operationId: the persisted query ID (e.g. "PopmenuClient/abc123…")
 *
 * The x-popmenu-client-uuid header is required by the GraphQL endpoint but accepts any
 * random UUID — it is used only for analytics attribution.
 */

import Anthropic from '@anthropic-ai/sdk'
import { randomUUID } from 'crypto'
import type { SourceConfig, SourceResult, LogFn } from '@/lib/crawlerTypes'
import { enrichEvents } from './_enrich'

/** How many days ahead to expand recurring events */
const RECURRING_HORIZON_DAYS = 60

type PopmenuCalendarEvent = {
  id: number
  name: string
  description: string | null
  startAt: string        // "YYYY-MM-DD" — base/original start date
  startTime: number | null  // seconds from midnight (local)
  endTime: number | null    // seconds from midnight (local)
  isAllDay: boolean
  isRecurring: boolean
  isMonday: boolean
  isTuesday: boolean
  isWednesday: boolean
  isThursday: boolean
  isFriday: boolean
  isSaturday: boolean
  isSunday: boolean
  calendarEventRecurringExceptions: Array<{ date?: string } | string>
}

function secondsToTime(secs: number): string {
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  const s = secs % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T00:00:00`)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

/** JS Date.getDay() index (0=Sun) for each PopMenu boolean flag */
const DAY_FLAGS: Array<[keyof PopmenuCalendarEvent, number]> = [
  ['isSunday', 0],
  ['isMonday', 1],
  ['isTuesday', 2],
  ['isWednesday', 3],
  ['isThursday', 4],
  ['isFriday', 5],
  ['isSaturday', 6],
]

type ExpandedEvent = {
  title: string
  date: string
  start_time: string | null
  end_time: string | null
  description: string | null
}

function expandPopmenuEvent(
  ev: PopmenuCalendarEvent,
  today: string,
  horizon: string,
): ExpandedEvent[] {
  const title = ev.name.trim()
  const description = ev.description?.trim() || null
  const startTime = ev.isAllDay || ev.startTime == null ? null : secondsToTime(ev.startTime)
  const endTime = ev.isAllDay || ev.endTime == null ? null : secondsToTime(ev.endTime)

  // Build exception set
  const exceptions = new Set<string>()
  for (const ex of ev.calendarEventRecurringExceptions ?? []) {
    const d = typeof ex === 'string' ? ex : (ex as { date?: string }).date
    if (d) exceptions.add(d)
  }

  if (!ev.isRecurring) {
    const date = ev.startAt
    if (date >= today && date <= horizon && !exceptions.has(date)) {
      return [{ title, date, start_time: startTime, end_time: endTime, description }]
    }
    return []
  }

  // Collect target weekday indices
  const targetDays = new Set<number>()
  for (const [flag, dayIndex] of DAY_FLAGS) {
    if (ev[flag]) targetDays.add(dayIndex)
  }
  if (targetDays.size === 0) return []

  const results: ExpandedEvent[] = []
  const cur = new Date(`${today}T00:00:00`)
  const end = new Date(`${horizon}T00:00:00`)
  while (cur <= end) {
    if (targetDays.has(cur.getDay())) {
      const dateStr = cur.toISOString().slice(0, 10)
      if (!exceptions.has(dateStr)) {
        results.push({ title, date: dateStr, start_time: startTime, end_time: endTime, description })
      }
    }
    cur.setDate(cur.getDate() + 1)
  }
  return results
}

export async function fetchPopmenu(
  config: Extract<SourceConfig, { type: 'popmenu' }>,
  today: string,
  log: LogFn,
  anthropic: Anthropic,
): Promise<SourceResult> {
  const { siteBase, sectionId, operationId } = config
  const graphqlUrl = `${siteBase.replace(/\/$/, '')}/graphql`
  const horizon = addDays(today, RECURRING_HORIZON_DAYS)

  // rangeStartAt: start of today in UTC (midnight Mountain Time ≈ 07:00 UTC)
  const rangeStartAt = `${today}T07:00:00.000Z`

  log(`Fetching PopMenu events (sectionId ${sectionId})…`)
  const res = await fetch(graphqlUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)',
      'x-popmenu-client-uuid': randomUUID(),
      'referer': `${siteBase}/events`,
    },
    body: JSON.stringify({
      operationName: 'customPageCalendarSection',
      variables: { rangeStartAt, limit: 60, sectionId },
      extensions: { operationId },
    }),
    signal: AbortSignal.timeout(15_000),
  })

  if (!res.ok) throw new Error(`HTTP ${res.status} from PopMenu GraphQL`)

  const json = await res.json() as {
    data?: { customPageSection?: { upcomingCalendarEvents?: PopmenuCalendarEvent[] } }
    errors?: Array<{ message: string }>
  }

  if (json.errors?.length) {
    throw new Error(`GraphQL error: ${json.errors[0].message}`)
  }

  const rawEvents: PopmenuCalendarEvent[] =
    json.data?.customPageSection?.upcomingCalendarEvents ?? []
  log(`  ${rawEvents.length} event definition(s) loaded`, 'muted')

  const expanded: ExpandedEvent[] = []
  for (const ev of rawEvents) {
    expanded.push(...expandPopmenuEvent(ev, today, horizon))
  }
  expanded.sort((a, b) => a.date.localeCompare(b.date))
  log(`  ${expanded.length} upcoming occurrence(s) after expansion`, 'muted')

  if (expanded.length === 0) return { events: [], trucks: [] }

  const uniqueNames = [...new Set(expanded.map(e => e.title))]
  log(`Enriching ${uniqueNames.length} unique event name(s) with Claude…`)
  const enriched = await enrichEvents(uniqueNames, anthropic)

  const events = expanded
    .filter(e => enriched.get(e.title)?.category !== 'skip')
    .map(e => {
      const entry = enriched.get(e.title)
      return {
        title: entry?.title ?? e.title,
        date: e.date,
        start_time: e.start_time,
        end_time: e.end_time,
        description: entry?.description ?? e.description,
        cost: 0,
      }
    })

  log(`  ${events.length} event(s) ready to sync`, events.length > 0 ? 'success' : 'muted')
  return { events, trucks: [] }
}
