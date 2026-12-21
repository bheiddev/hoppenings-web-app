import Anthropic from '@anthropic-ai/sdk'
import { stripHtml } from '@/lib/crawlerUtils'
import type { SourceConfig, SourceResult, LogFn } from '@/lib/crawlerTypes'
import { enrichEvents } from './_enrich'

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

/** Weekday abbreviation → JS Date.getDay() index (0=Sun) */
const DAY_INDEX: Record<string, number> = { su: 0, mo: 1, tu: 2, we: 3, th: 4, fr: 5, sa: 6 }

/** How many days ahead to expand recurring events */
const RECURRING_HORIZON_DAYS = 90

type ElfsightEvent = {
  id: string
  name: string
  start: { type: string; date: string; time: string }
  end: { type: string; date: string; time: string }
  repeatPeriod: 'noRepeat' | 'weeklyOn' | 'custom'
  repeatWeeklyOnDays: string[]
  repeatEnds: 'never' | 'onDate' | 'onOccurrences'
  repeatEndsDate: string | null
  exceptions: string[]
  description: string
  isAllDay: boolean
}

type ExpandedEvent = {
  title: string
  date: string
  start_time: string | null
  end_time: string | null
  description: string | null
}

function padTime(hhmm: string): string {
  if (!hhmm) return '00:00:00'
  const parts = hhmm.split(':')
  return `${(parts[0] ?? '00').padStart(2, '0')}:${(parts[1] ?? '00').padStart(2, '0')}:00`
}

function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T00:00:00`)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Expand an Elfsight event definition into concrete date occurrences within [today, horizon]. */
function expandEvent(e: ElfsightEvent, today: string, horizon: string): ExpandedEvent[] {
  const title = e.name.trim()
  const description = stripHtml(e.description)
  const startTime = e.isAllDay ? null : padTime(e.start.time)
  const endTime = e.isAllDay ? null : padTime(e.end.time)
  const exceptionSet = new Set(e.exceptions ?? [])

  if (e.repeatPeriod === 'noRepeat') {
    const date = e.start.date
    if (date >= today && date <= horizon && !exceptionSet.has(date)) {
      return [{ title, date, start_time: startTime, end_time: endTime, description }]
    }
    return []
  }

  // Recurring — weeklyOn / custom with weekday list
  const targetDays = new Set(
    (e.repeatWeeklyOnDays ?? []).map(d => DAY_INDEX[d]).filter(d => d !== undefined)
  )
  if (targetDays.size === 0) return []

  const repeatEnd =
    e.repeatEnds === 'onDate' && e.repeatEndsDate
      ? (e.repeatEndsDate < horizon ? e.repeatEndsDate : horizon)
      : horizon

  const results: ExpandedEvent[] = []
  const start = new Date(`${today}T00:00:00`)
  const end = new Date(`${repeatEnd}T00:00:00`)
  for (const cur = new Date(start); cur <= end; cur.setDate(cur.getDate() + 1)) {
    if (targetDays.has(cur.getDay())) {
      const dateStr = cur.toISOString().slice(0, 10)
      if (!exceptionSet.has(dateStr)) {
        results.push({ title, date: dateStr, start_time: startTime, end_time: endTime, description })
      }
    }
  }
  return results
}

export async function fetchElfsight(
  config: Extract<SourceConfig, { type: 'elfsight' }>,
  today: string,
  log: LogFn,
  anthropic: Anthropic | null,
): Promise<SourceResult> {
  const { widgetId, pageUrl } = config
  const bootUrl =
    `https://core.service.elfsight.com/p/boot/?page=${encodeURIComponent(pageUrl)}&w=${widgetId}`
  const horizon = addDays(today, RECURRING_HORIZON_DAYS)

  log('Fetching Elfsight event calendar…')
  const res = await fetch(bootUrl, { headers: HEADERS, signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} from Elfsight`)

  const json = await res.json() as {
    data?: { widgets?: Record<string, { data?: { settings?: { events?: ElfsightEvent[] } } }> }
  }
  const rawEvents: ElfsightEvent[] =
    json.data?.widgets?.[widgetId]?.data?.settings?.events ?? []

  log(`  ${rawEvents.length} event definitions loaded`, 'muted')

  const expanded: ExpandedEvent[] = []
  for (const e of rawEvents) {
    expanded.push(...expandEvent(e, today, horizon))
  }
  expanded.sort((a, b) => a.date.localeCompare(b.date))
  log(`  ${expanded.length} upcoming occurrence(s) after expansion`, 'muted')

  if (expanded.length === 0) return { events: [], trucks: [] }

  // Enrich: normalize titles (Live Music: <Artist>) and fill descriptions
  if (anthropic) {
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

  const events = expanded.map(e => ({
    title: e.title,
    date: e.date,
    start_time: e.start_time,
    end_time: e.end_time,
    description: e.description,
    cost: 0,
  }))

  log(`  ${events.length} event(s) ready to sync`, events.length > 0 ? 'success' : 'muted')
  return { events, trucks: [] }
}
