import Anthropic from '@anthropic-ai/sdk'
import { toEastern } from '@/lib/crawlerUtils'
import type { SourceConfig, SourceResult, LogFn, ParsedEvent, ParsedTruck } from '@/lib/crawlerTypes'

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

type RawVEvent = { summary: string; dtstart: string; dtend: string }

/** Parse VEVENT blocks out of an iCal string. */
function parseIcal(ics: string): RawVEvent[] {
  const events: RawVEvent[] = []
  for (const block of ics.split('BEGIN:VEVENT').slice(1)) {
    const get = (key: string) => {
      const unfolded = block.replace(/\r?\n[ \t]/g, '')
      const m = unfolded.match(new RegExp(`${key}(?:;[^:]*)?:([^\r\n]+)`))
      return m ? m[1].trim() : ''
    }
    const summary = get('SUMMARY')
    const dtstart = get('DTSTART')
    const dtend = get('DTEND')
    if (dtstart) events.push({ summary, dtstart, dtend })
  }
  return events
}

/**
 * Convert iCal datetime to YYYY-MM-DD and HH:MM:SS in Eastern Time.
 * Handles both UTC (Z suffix) and floating/local formats.
 */
function parseDt(raw: string): { date: string; time: string } | null {
  const allDay = raw.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (allDay) return { date: `${allDay[1]}-${allDay[2]}-${allDay[3]}`, time: '00:00:00' }

  const dt = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/)
  if (!dt) return null

  const isUtc = dt[7] === 'Z'
  const isoStr = `${dt[1]}-${dt[2]}-${dt[3]}T${dt[4]}:${dt[5]}:${dt[6]}${isUtc ? 'Z' : ''}`
  const d = new Date(isoStr)
  if (isNaN(d.getTime())) return null

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '00'
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}:${get('second')}`,
  }
}

type Category = 'food_truck' | 'event' | 'skip'
type EnrichedEntry = { category: Category; title: string; description: string | null }

/** Use Claude Haiku to enrich unique event names with category, display title, and description. */
async function enrichEvents(names: string[], anthropic: Anthropic): Promise<Map<string, EnrichedEntry>> {
  if (names.length === 0) return new Map()

  const numbered = names.map((n, i) => `${i + 1}. ${n || '(empty)'}`).join('\n')
  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 4000,
    messages: [{
      role: 'user',
      content:
        `These are event calendar entries from a brewery that hosts food trucks, live music acts, and special events.\n\n` +
        `For each entry:\n` +
        `1. category — one of: food_truck, event, or skip\n` +
        `   - food_truck: a food truck or food vendor (BBQ, pizza, catering, etc.)\n` +
        `   - event: live music, trivia, bingo, happy hour, themed night, or any hosted activity\n` +
        `   - skip: holidays, closures, internal notes, or anything not a real customer-facing event\n` +
        `2. title — a clean display title following these rules:\n` +
        `   - If the entry is a musician, solo artist, or band name (e.g. "Neil Grover", "Cubbage - Full Band", "Ricky Bobby Duo"), format as: "Live Music: [name]"\n` +
        `   - If the entry is blank or "(empty)", use: "Live Music"\n` +
        `   - For food trucks, trivia nights, and other non-music events, use the entry name as-is (cleaned up)\n` +
        `3. description — 1–2 sentences for a brewery event listing.\n` +
        `   - For live music: mention the artist/band name and keep it inviting\n` +
        `   - For food trucks: describe the cuisine style\n` +
        `   - For other events: describe what attendees can expect\n` +
        `   - Null for skip\n\n` +
        `Return ONLY a JSON object keyed by entry number, e.g.:\n` +
        `{"1":{"category":"event","title":"Live Music: Neil Grover","description":"Join us for a live performance by Neil Grover."}}\n\n` +
        `Entries:\n${numbered}`,
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '{}'
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    const parsed = JSON.parse(cleaned) as Record<string, { category?: string; title?: string; description?: string | null }>
    const map = new Map<string, EnrichedEntry>()
    names.forEach((name, i) => {
      const entry = parsed[String(i + 1)]
      const cat = entry?.category
      map.set(name, {
        category: (cat === 'food_truck' || cat === 'event' || cat === 'skip') ? cat : 'event',
        title: entry?.title?.trim() || (name || 'Live Music'),
        description: entry?.description ?? null,
      })
    })
    return map
  } catch {
    return new Map(names.map(n => [n, { category: 'event' as Category, title: n || 'Live Music', description: null }]))
  }
}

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
