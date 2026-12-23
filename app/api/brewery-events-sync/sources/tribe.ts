import Anthropic from '@anthropic-ai/sdk'
import type { SourceConfig, SourceResult, LogFn, ParsedEvent } from '@/lib/crawlerTypes'
import { enrichEvents } from './_enrich'

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept-Encoding': 'gzip, deflate, br',
  'Cache-Control': 'no-cache',
  'Pragma': 'no-cache',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
}

function parseTribeEvent(e: unknown, today: string): ParsedEvent | null {
  const ev = e as Record<string, unknown>
  const startDate = typeof ev.start_date === 'string' ? ev.start_date : ''
  const datePart = startDate.slice(0, 10)
  if (!datePart || datePart < today) return null
  const timePart = startDate.slice(11, 19) || null
  const endDate = typeof ev.end_date === 'string' ? ev.end_date : ''
  const endTime = endDate.slice(11, 19) || null
  const title = typeof ev.title === 'string' ? ev.title.replace(/<[^>]+>/g, '').trim() : ''
  if (!title) return null
  const costStr = typeof ev.cost === 'string' ? ev.cost.trim() : ''
  const cost = !costStr || costStr === 'Free' || costStr === '0'
    ? 0
    : parseFloat(costStr.replace(/[^0-9.]/g, '')) || 0
  const description = typeof ev.description === 'string'
    ? ev.description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || null
    : null
  return { title, date: datePart, start_time: timePart, end_time: endTime, cost, description }
}

/** Fetch all pages from The Events Calendar REST API. Returns null if the endpoint is unavailable. */
async function tryTribeApi(siteOrigin: string, today: string): Promise<ParsedEvent[] | null> {
  const firstUrl = `${siteOrigin}/wp-json/tribe/events/v1/events?per_page=50&start_date=${today}&status=publish`
  const allEvents: ParsedEvent[] = []

  try {
    let nextUrl: string | null = firstUrl
    let pages = 0
    while (nextUrl && pages < 10) {
      const res = await fetch(nextUrl, {
        headers: { ...HEADERS, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) return pages === 0 ? null : allEvents
      const json = await res.json() as { events?: unknown[]; next_rest_url?: string | null }
      if (pages === 0 && (!json?.events || !Array.isArray(json.events))) return null

      for (const e of (json.events ?? [])) {
        const parsed = parseTribeEvent(e, today)
        if (parsed) allEvents.push(parsed)
      }

      nextUrl = typeof json.next_rest_url === 'string' ? json.next_rest_url : null
      pages++
    }
    return allEvents
  } catch {
    return allEvents.length > 0 ? allEvents : null
  }
}

/** Find the best 30k-char window in the HTML that contains event content. */
function findEventSlice(html: string): string {
  const eventKeywords = ['tribe-events', 'tribe_events', 'events-list', 'eventlist', 'event-title',
    'event-date', 'upcoming-events', 'wp-block-events', 'eventbrite']
  for (const kw of eventKeywords) {
    const idx = html.toLowerCase().indexOf(kw)
    if (idx !== -1) {
      const start = Math.max(0, idx - 2000)
      return html.slice(start, Math.min(html.length, start + 30_000))
    }
  }
  return html.length > 30_000 ? html.slice(html.length - 30_000) : html
}

async function extractEventsWithClaude(
  html: string,
  pageUrl: string,
  today: string,
  anthropic: Anthropic,
  onLog: (msg: string) => void,
): Promise<ParsedEvent[]> {
  const snippet = findEventSlice(html)
  onLog(`  sending ${snippet.length.toLocaleString()} chars to Claude…`)

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 3000,
    messages: [{
      role: 'user',
      content:
        `The following is HTML from a brewery website events page: ${pageUrl}\n` +
        `Today's date is ${today}. Extract all upcoming events (on or after today).\n` +
        `For each event return a JSON object with these fields:\n` +
        `  title: string — event name\n` +
        `  date: "YYYY-MM-DD" — event date\n` +
        `  start_time: "HH:MM:SS" or null — 24-hour time\n` +
        `  end_time: "HH:MM:SS" or null — 24-hour time if shown\n` +
        `  cost: number or null — 0 if free, dollar amount if paid\n` +
        `  description: string or null — brief description if present\n` +
        `Return a raw JSON array only. No markdown, no explanation.\n` +
        `If you cannot find any events in this HTML, return [].\n\n` +
        `HTML:\n${snippet}`,
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '[]'
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    const parsed = JSON.parse(cleaned)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    onLog(`  Claude parse failed: ${raw.slice(0, 200)}`)
    return []
  }
}

export async function fetchTribe(
  config: Extract<SourceConfig, { type: 'tribe' }>,
  today: string,
  log: LogFn,
  anthropic: Anthropic | null,
): Promise<SourceResult> {
  const { pageUrl } = config
  const siteOrigin = new URL(pageUrl).origin

  log(`Trying Tribe Events API at ${siteOrigin}/wp-json/tribe/events/v1/events…`)
  const tribeEvents = await tryTribeApi(siteOrigin, today)

  let rawEvents: ParsedEvent[] = []

  if (tribeEvents !== null) {
    log(`  Tribe API returned ${tribeEvents.length} event(s)`, tribeEvents.length > 0 ? 'success' : 'muted')
    if (tribeEvents.length > 0) {
      rawEvents = tribeEvents
    } else {
      log('  no upcoming events via Tribe API, falling back to HTML parse…', 'muted')
    }
  } else {
    log('  Tribe API unavailable, falling back to HTML parse…', 'muted')
  }

  if (rawEvents.length === 0) {
    if (!anthropic) {
      log('  no Anthropic client — skipping HTML fallback', 'muted')
      return { events: [], trucks: [] }
    }

    log(`Fetching ${pageUrl}…`)
    const res = await fetch(pageUrl, {
      headers: HEADERS,
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching page`)
    const html = await res.text()
    log(`  got ${html.length.toLocaleString()} chars`, 'muted')

    log('Extracting events with Claude…')
    rawEvents = await extractEventsWithClaude(html, pageUrl, today, anthropic,
      msg => log(msg, 'muted'))
    log(`  found ${rawEvents.length} upcoming event(s)`, rawEvents.length > 0 ? 'success' : 'muted')
  }

  if (rawEvents.length === 0 || !anthropic) return { events: rawEvents, trucks: [] }

  // Enrich: normalize titles (Live Music: <Artist>) and fill descriptions
  const uniqueNames = [...new Set(rawEvents.map(e => e.title))]
  log(`Enriching ${uniqueNames.length} unique event name(s) with Claude…`)
  const enriched = await enrichEvents(uniqueNames, anthropic)

  const events = rawEvents.map(e => {
    const entry = enriched.get(e.title)
    return {
      ...e,
      title: entry?.title ?? e.title,
      description: entry?.description ?? e.description,
    }
  }).filter((e, i) => enriched.get(rawEvents[i].title)?.category !== 'skip')

  log(`  ${events.length} event(s) ready to sync`, events.length > 0 ? 'success' : 'muted')
  return { events, trucks: [] }
}
