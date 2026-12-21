import Anthropic from '@anthropic-ai/sdk'
import type { SourceConfig, SourceResult, LogFn, ParsedEvent, ParsedTruck } from '@/lib/crawlerTypes'
import { parseIcal, parseDt } from './_ical-parse'
import { enrichEvents } from './_enrich'
import type { Category } from './_enrich'

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

export async function fetchIcal(
  config: Extract<SourceConfig, { type: 'ical' }>,
  today: string,
  log: LogFn,
  anthropic: Anthropic | null,
): Promise<SourceResult> {
  const { pageUrl, calendarIndex } = config

  // 1. Discover iCal URL from the unified calendar page
  log(`Fetching calendar page…`)
  const pageRes = await fetch(pageUrl, { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
  if (!pageRes.ok) throw new Error(`HTTP ${pageRes.status} fetching page`)
  const pageHtml = await pageRes.text()

  // The Wix site renders iframes via JS. Wrapper URLs live in the Wix features JSON.
  const featuresMatch = pageHtml.match(
    /href="(https:\/\/siteassets\.parastorage\.com[^"]+module=thunderbolt-features[^"]+)"\s[^>]*id="features_(?!masterPage)[^"]+"/
  )
  if (!featuresMatch) throw new Error('Could not find Wix features prefetch URL in page')

  log(`  fetching Wix page features JSON…`, 'muted')
  const featuresRes = await fetch(featuresMatch[1], { headers: HEADERS, signal: AbortSignal.timeout(15_000) })
  if (!featuresRes.ok) throw new Error(`HTTP ${featuresRes.status} fetching features`)
  const featuresText = await featuresRes.text()

  // Extract filesusr wrapper URLs in document order
  const wrapperMatches = [...featuresText.matchAll(/https:\/\/[^"'\s]*filesusr\.com\/html\/[^"'\s]+/g)]
  const wrapperUrl = wrapperMatches[calendarIndex]?.[0]
  if (!wrapperUrl) throw new Error(`Could not find calendar iframe #${calendarIndex} in features JSON`)
  log(`  found wrapper iframe #${calendarIndex}`, 'muted')

  const wrapperRes = await fetch(wrapperUrl, { headers: HEADERS, signal: AbortSignal.timeout(10_000) })
  if (!wrapperRes.ok) throw new Error(`HTTP ${wrapperRes.status} fetching wrapper`)
  const wrapperHtml = await wrapperRes.text()

  const embedMatch = wrapperHtml.match(/calendar\.google\.com\/calendar\/embed\?src=([^&"']+)/)
  if (!embedMatch) throw new Error('Could not find Google Calendar embed src in wrapper')
  const calendarId = decodeURIComponent(embedMatch[1])
  const icalUrl = `https://calendar.google.com/calendar/ical/${encodeURIComponent(calendarId)}/public/basic.ics`
  log(`  calendar: ${calendarId}`, 'muted')

  // 2. Fetch iCal feed
  log(`Fetching iCal feed…`)
  const res = await fetch(icalUrl, { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching iCal`)
  const ics = await res.text()
  log(`  got ${ics.length.toLocaleString()} chars`, 'muted')

  // 3. Parse and filter to upcoming events
  const raw = parseIcal(ics)
  const upcoming = raw
    .map(e => ({ ...e, parsed: parseDt(e.dtstart), parsedEnd: parseDt(e.dtend) }))
    .filter(e => e.parsed && e.parsed.date >= today)
  log(`  ${raw.length} total events, ${upcoming.length} upcoming`, 'muted')

  if (upcoming.length === 0) return { events: [], trucks: [] }

  // 4. Enrich with Claude if available
  const events: ParsedEvent[] = []
  const trucks: ParsedTruck[] = []

  if (anthropic) {
    const uniqueNames = [...new Set(upcoming.map(e => e.summary))]
    log(`Enriching ${uniqueNames.length} unique event name(s) with Claude…`)
    const enriched = await enrichEvents(uniqueNames, anthropic)
    const counts = { food_truck: 0, event: 0, skip: 0 }
    for (const e of enriched.values()) counts[e.category]++
    log(`  ${counts.event} event(s), ${counts.food_truck} food truck(s), ${counts.skip} skipped`, 'muted')

    for (const e of upcoming) {
      if (!e.parsed) continue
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
  } else {
    for (const e of upcoming) {
      if (!e.parsed) continue
      const { date, time: start_time } = e.parsed
      const end_time = e.parsedEnd?.time ?? null
      events.push({ title: e.summary || 'Live Music', date, start_time, end_time, description: null, cost: 0 })
    }
  }

  log(`  ${events.length} event(s), ${trucks.length} food truck(s) ready to sync`, 'muted')
  return { events, trucks }
}
