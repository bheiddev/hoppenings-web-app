import { toTz, decodeEntities, stripHtml } from '@/lib/crawlerUtils'
import type { SourceConfig, SourceResult, LogFn, ParsedEvent, ParsedTruck } from '@/lib/crawlerTypes'

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

const SKIP_PATTERNS = [
  /\ball locations\b/i,
  /\b(clos(e|ing|ed)|open(ing)?)\b.{0,40}\b(early|at \d|pm|am)\b/i,
  /\bkitchen\b.{0,20}\bclos/i,
  /\btap(room)?\b.{0,20}\bclos/i,
]

function isFoodTruck(title: string): boolean {
  return /\bfood.?truck/i.test(title)
}

function isRealEvent(title: string): boolean {
  return !SKIP_PATTERNS.some(p => p.test(title))
}

/** Map location hint to the event title prefix used by Goat Patch. */
function locationPrefix(hint: string): string {
  const h = hint.toLowerCase()
  if (h.includes('lincoln')) return 'LC |'
  if (h.includes('northgate') || h.includes('north gate') || h.includes('ng')) return 'NG |'
  if (h.includes('monument') || h.includes('mnmt') || h.includes('mon')) return 'MNMT |'
  return ''
}

function extractTruckName(title: string): string {
  return title
    .replace(/\bfood.?truck[s]?\b/gi, '')
    .replace(/^[\s:\-–—]+/, '')
    .replace(/[\s:\-–—]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    || title.trim()
}

/**
 * Clean up Squarespace event descriptions:
 * - Ensure a space follows sentence-ending punctuation before the next word
 * - If more than one sentence ends in "!", convert all but the last to "."
 */
function cleanDescription(text: string): string {
  // Add missing space after .!? when immediately followed by a capital letter or digit
  let cleaned = text.replace(/([.!?])([A-Z0-9])/g, '$1 $2')

  // Count exclamation-point sentence endings
  const exclamCount = (cleaned.match(/!/g) ?? []).length
  if (exclamCount > 1) {
    let seen = 0
    cleaned = cleaned.replace(/!/g, (match) => {
      seen++
      return seen < exclamCount ? '.' : match
    })
  }

  return cleaned
}

function extractCost(text: string): number | null {
  const m = text.match(/\$\s*(\d+(?:\.\d{2})?)/)
  return m ? parseFloat(m[1]) : null
}

function extractTicketUrl(html: string): string | null {
  const pattern = /<a\s[^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/gi
  let match: RegExpExecArray | null
  while ((match = pattern.exec(html)) !== null) {
    const href = match[1]
    const label = match[2].toLowerCase()
    if (
      /ticket|register|rsvp|buy|eventbrite|eventfarm|universe\.com/i.test(href) ||
      /ticket|register|rsvp|buy now|get tickets/i.test(label)
    ) {
      return decodeEntities(href)
    }
  }
  return null
}

async function fetchCrumb(crumbPage: string): Promise<string | null> {
  try {
    const res = await fetch(crumbPage, {
      headers: HEADERS,
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) return null
    const html = await res.text()
    const m = html.match(/"crumb"\s*:\s*"([^"]+)"/)
    if (m) return m[1]
    const a = html.match(/data-crumb="([^"]+)"/)
    return a ? a[1] : null
  } catch {
    return null
  }
}

async function fetchMonthItems(
  siteBase: string,
  collectionId: string,
  monthStr: string,
  crumb: string | null,
  crumbPage: string,
): Promise<unknown[]> {
  const params = new URLSearchParams({ month: monthStr, collectionId })
  if (crumb) params.set('crumb', crumb)
  const res = await fetch(`${siteBase}/api/open/GetItemsByMonth?${params}`, {
    headers: { ...HEADERS, Accept: 'application/json', Referer: crumbPage },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const json = await res.json()
  return Array.isArray(json) ? json : (json?.upcoming ?? json?.items ?? [])
}

async function fetchEventDetail(
  siteBase: string,
  crumbPage: string,
  fullUrl: string,
): Promise<{ description: string | null; cost: number | null; ticketUrl: string | null }> {
  try {
    const res = await fetch(`${siteBase}${fullUrl}?format=json`, {
      headers: { ...HEADERS, Accept: 'application/json', Referer: crumbPage },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return { description: null, cost: null, ticketUrl: null }
    const json = await res.json() as Record<string, unknown>
    const item = (json?.item as Record<string, unknown> | undefined) ?? json
    const rawBody = typeof item?.body === 'string' ? item.body : ''
    const ticketUrl = extractTicketUrl(rawBody)
    const rawDescription = stripHtml(rawBody) || null
    const description = rawDescription ? cleanDescription(rawDescription) : null
    const cost = description ? extractCost(description) : null
    return { description, cost, ticketUrl }
  } catch {
    return { description: null, cost: null, ticketUrl: null }
  }
}

export async function fetchSquarespace(
  config: Extract<SourceConfig, { type: 'squarespace' }>,
  today: string,
  log: LogFn,
): Promise<SourceResult> {
  const {
    siteBase,
    collectionId,
    crumbPage,
    locationHint,
    foodTrucks: includeTrucks = false,
    timeZone = 'America/Denver',
  } = config

  const prefix = locationHint ? locationPrefix(locationHint) : ''
  if (locationHint && !prefix) {
    throw new Error(`Unknown location hint "${locationHint}" — expected Lincoln Center, Northgate, or Monument.`)
  }

  log('Fetching crumb token…')
  const crumb = await fetchCrumb(crumbPage).catch(() => null)
  log(crumb ? `  crumb: ${crumb.slice(0, 20)}…` : '  no crumb, trying without', 'muted')

  const now = new Date()
  let allItems: unknown[] = []
  for (let offset = 0; offset <= 2; offset++) {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1)
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const monthStr = `${mm}-${d.getFullYear()}`
    log(`Fetching events for ${monthStr}…`)
    try {
      const items = await fetchMonthItems(siteBase, collectionId, monthStr, crumb, crumbPage)
      log(`  got ${items.length} item(s)`, 'muted')
      allItems = allItems.concat(items)
    } catch (err) {
      log(`  failed for ${monthStr}: ${String(err)}`, 'muted')
    }
  }

  type Candidate = { title: string; date: string; start_time: string; end_time: string | null; fullUrl: string | null }
  const eventCandidates: Candidate[] = []
  const trucks: ParsedTruck[] = []

  for (const item of allItems) {
    const it = item as Record<string, unknown>
    const rawTitle = typeof it.title === 'string' ? it.title.trim() : ''
    if (prefix && !rawTitle.startsWith(prefix)) continue

    const title = decodeEntities(rawTitle.slice(prefix.length).trim())

    const sc = it.structuredContent as Record<string, unknown> | undefined
    const startMs = typeof sc?.startDate === 'number' ? sc.startDate : null
    const endMs = typeof sc?.endDate === 'number' ? sc.endDate : null
    if (!startMs) continue

    const { date, time: start_time } = toTz(startMs, timeZone)
    const end_time = endMs ? toTz(endMs, timeZone).time : null
    if (date < today) continue

    if (isFoodTruck(title)) {
      if (includeTrucks) {
        const name = extractTruckName(title)
        if (name) trucks.push({ name, date })
      }
      continue
    }

    if (!isRealEvent(title)) continue

    const fullUrl = typeof it.fullUrl === 'string' ? it.fullUrl : null
    eventCandidates.push({ title, date, start_time, end_time, fullUrl })
  }

  log(`  ${eventCandidates.length} event(s), ${trucks.length} food truck(s) found`, 'muted')

  // Fetch event details in parallel
  const details = await Promise.all(
    eventCandidates.map(c =>
      c.fullUrl
        ? fetchEventDetail(siteBase, crumbPage, c.fullUrl)
        : Promise.resolve({ description: null, cost: null, ticketUrl: null })
    )
  )

  const events: ParsedEvent[] = eventCandidates.map((c, i) => {
    const { description, cost, ticketUrl } = details[i]
    const fullDescription = ticketUrl
      ? `Tickets: ${ticketUrl}${description ? `\n\n${description}` : ''}`
      : description
    return {
      title: c.title,
      date: c.date,
      start_time: c.start_time,
      end_time: c.end_time,
      cost: cost ?? 0,
      description: fullDescription,
    }
  })

  log(`  ${events.length} event(s) ready to sync`, events.length > 0 ? 'success' : 'muted')
  return { events, trucks }
}
