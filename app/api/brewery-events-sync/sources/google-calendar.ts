import Anthropic from '@anthropic-ai/sdk'
import type { SourceConfig, SourceResult, LogFn, ParsedEvent, ParsedTruck } from '@/lib/crawlerTypes'
import { parseIcal, parseDt } from './_ical-parse'
import { enrichEvents } from './_enrich'
import type { Category } from './_enrich'

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

export async function fetchGoogleCalendar(
  config: Extract<SourceConfig, { type: 'google-calendar' }>,
  today: string,
  log: LogFn,
  anthropic: Anthropic,
): Promise<SourceResult> {
  const { calendarIds } = config

  // Collect all upcoming raw events across all calendar IDs
  const allUpcoming: Array<{ summary: string; dtstart: string; dtend: string; parsed: { date: string; time: string }; parsedEnd: { date: string; time: string } | null }> = []

  for (const calendarId of calendarIds) {
    const icalUrl = `https://calendar.google.com/calendar/ical/${encodeURIComponent(calendarId)}/public/basic.ics`
    log(`Fetching calendar ${calendarId.slice(0, 20)}…`)
    const res = await fetch(icalUrl, { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
    if (!res.ok) {
      log(`  HTTP ${res.status} — skipping`, 'error')
      continue
    }
    const ics = await res.text()
    log(`  got ${ics.length.toLocaleString()} chars`, 'muted')

    const raw = parseIcal(ics)
    const upcoming = raw
      .map(e => ({ ...e, parsed: parseDt(e.dtstart), parsedEnd: parseDt(e.dtend) }))
      .filter((e): e is typeof e & { parsed: NonNullable<typeof e.parsed> } =>
        e.parsed !== null && e.parsed.date >= today
      )
    log(`  ${raw.length} total, ${upcoming.length} upcoming`, 'muted')
    allUpcoming.push(...upcoming)
  }

  if (allUpcoming.length === 0) return { events: [], trucks: [] }

  // Deduplicate by summary+date in case calendars overlap
  const seen = new Set<string>()
  const deduped = allUpcoming.filter(e => {
    const key = `${e.summary}|${e.parsed.date}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  // Enrich with Claude
  const uniqueNames = [...new Set(deduped.map(e => e.summary))]
  log(`Enriching ${uniqueNames.length} unique event name(s) with Claude…`)
  const enriched = await enrichEvents(uniqueNames, anthropic)
  const counts = { food_truck: 0, event: 0, skip: 0 }
  for (const e of enriched.values()) counts[e.category]++
  log(`  ${counts.event} event(s), ${counts.food_truck} food truck(s), ${counts.skip} skipped`, 'muted')

  const events: ParsedEvent[] = []
  const trucks: ParsedTruck[] = []

  for (const e of deduped) {
    const entry = enriched.get(e.summary) ?? { category: 'event' as Category, title: e.summary || 'Live Music', description: null }
    const { category: cat, title, description } = entry
    const { date, time: start_time } = e.parsed
    const end_time = e.parsedEnd?.time ?? null

    if (cat === 'skip') continue
    if (cat === 'food_truck') {
      trucks.push({ name: title, date })
    } else {
      events.push({ title, date, start_time, end_time, description, cost: 0 })
    }
  }

  log(`  ${events.length} event(s), ${trucks.length} food truck(s) ready to sync`, 'muted')
  return { events, trucks }
}
