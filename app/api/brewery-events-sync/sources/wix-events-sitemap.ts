import type { SourceConfig, SourceResult, LogFn } from '@/lib/crawlerTypes'

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

/** Extract JSON-LD Event structured data from an event detail page's full HTML. */
function extractJsonLdEvent(html: string): { name?: string; startDate?: string; endDate?: string; description?: string } | null {
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(html)) !== null) {
    try {
      const data = JSON.parse(match[1]) as Record<string, unknown>
      // Handle direct Event or @graph array
      const items = Array.isArray(data['@graph'])
        ? (data['@graph'] as Record<string, unknown>[])
        : [data]
      for (const item of items) {
        if (item['@type'] === 'Event' && item.startDate) return item as never
      }
    } catch { /* malformed */ }
  }
  return null
}

/** Parse an ISO date/datetime string to YYYY-MM-DD. */
function toDateOnly(iso: string): string {
  return iso.slice(0, 10)
}

/** Parse an ISO datetime to HH:MM:SS (24-hour) or null. */
function toTimeOnly(iso: string): string | null {
  // e.g. "2026-12-28T19:00:00" or "2026-12-28T19:00:00.000Z"
  const timePart = iso.length > 10 ? iso.slice(11, 19) : null
  return timePart && /^\d{2}:\d{2}/.test(timePart) ? timePart : null
}

export async function fetchWixEventsSitemap(
  config: Extract<SourceConfig, { type: 'wix-events-sitemap' }>,
  today: string,
  log: LogFn,
): Promise<SourceResult> {
  const { siteBase } = config
  const sitemapUrl = `${siteBase.replace(/\/$/, '')}/event-pages-sitemap.xml`

  log(`Fetching event sitemap: ${sitemapUrl}`)
  const sitemapRes = await fetch(sitemapUrl, { headers: HEADERS, signal: AbortSignal.timeout(15_000) })
  if (!sitemapRes.ok) throw new Error(`HTTP ${sitemapRes.status} fetching sitemap`)
  const sitemapXml = await sitemapRes.text()

  // Extract all event detail page URLs
  const locRe = /<loc>(https?:\/\/[^<]+\/event-details\/[^<]+)<\/loc>/gi
  const eventUrls: string[] = []
  let m: RegExpExecArray | null
  while ((m = locRe.exec(sitemapXml)) !== null) {
    eventUrls.push(m[1].trim())
  }

  log(`  found ${eventUrls.length} event URL(s) in sitemap`, 'muted')
  if (eventUrls.length === 0) return { events: [], trucks: [] }

  // Fetch each event detail page concurrently (batched to avoid overwhelming)
  const BATCH = 5
  const results = []
  for (let i = 0; i < eventUrls.length; i += BATCH) {
    const batch = eventUrls.slice(i, i + BATCH)
    const batchResults = await Promise.all(
      batch.map(async (url) => {
        try {
          const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(15_000) })
          if (!res.ok) return null
          const html = await res.text()
          return { url, html }
        } catch {
          return null
        }
      })
    )
    results.push(...batchResults)
  }

  const events = []
  for (const r of results) {
    if (!r) continue
    const ld = extractJsonLdEvent(r.html)
    if (!ld?.startDate) continue

    const date = toDateOnly(ld.startDate)
    if (date < today) continue // past event

    events.push({
      title: (ld.name as string | undefined) ?? 'Event',
      date,
      start_time: toTimeOnly(ld.startDate),
      end_time: ld.endDate ? toTimeOnly(ld.endDate as string) : null,
      description: (ld.description as string | undefined) ?? null,
      cost: 0,
    })
  }

  // Sort by date ascending
  events.sort((a, b) => a.date.localeCompare(b.date))

  log(`  ${events.length} upcoming event(s) extracted`, events.length > 0 ? 'success' : 'muted')
  return { events, trucks: [] }
}
