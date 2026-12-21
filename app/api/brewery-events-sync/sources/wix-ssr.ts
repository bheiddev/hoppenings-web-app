import Anthropic from '@anthropic-ai/sdk'
import { toEastern, stripHtml } from '@/lib/crawlerUtils'
import type { SourceResult, LogFn } from '@/lib/crawlerTypes'
import { enrichEvents } from './_enrich'

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

type WixEvent = {
  id: string
  title: string
  description?: string
  scheduling: {
    config: {
      startDate: string
      endDate: string
      scheduleTbd: boolean
    }
  }
}

function extractEventsFromHtml(html: string): WixEvent[] {
  const marker = '"events":['
  const idx = html.indexOf(marker)
  if (idx === -1) return []
  const arrStart = idx + marker.length - 1
  let depth = 0, i = arrStart
  while (i < html.length) {
    if (html[i] === '[') depth++
    else if (html[i] === ']') { depth--; if (depth === 0) break }
    i++
  }
  try { return JSON.parse(html.slice(arrStart, i + 1)) as WixEvent[] } catch { return [] }
}

export async function fetchWixSsr(
  pageUrl: string,
  today: string,
  log: LogFn,
  anthropic: Anthropic | null,
): Promise<SourceResult> {
  log(`Fetching ${pageUrl}…`)
  const res = await fetch(pageUrl, { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching page`)
  const html = await res.text()
  log(`  got ${html.length.toLocaleString()} chars`, 'muted')

  const raw = extractEventsFromHtml(html)
  log(`  found ${raw.length} event(s) in SSR data`, 'muted')

  const events = raw
    .filter(e => e.scheduling?.config?.startDate && !e.scheduling.config.scheduleTbd)
    .map(e => {
      const cfg = e.scheduling.config
      const { date, time: start_time } = toEastern(cfg.startDate)
      const end_time = cfg.endDate ? toEastern(cfg.endDate).time : null
      return { title: e.title.trim(), date, start_time, end_time, description: stripHtml(e.description ?? ''), cost: 0 }
    })
    .filter(e => e.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))

  if (events.length === 0 || !anthropic) {
    log(`  ${events.length} upcoming`, events.length > 0 ? 'success' : 'muted')
    return { events, trucks: [] }
  }

  // Enrich: normalize titles (Live Music: <Artist>) and fill descriptions
  const uniqueNames = [...new Set(events.map(e => e.title))]
  log(`Enriching ${uniqueNames.length} unique event name(s) with Claude…`)
  const enriched = await enrichEvents(uniqueNames, anthropic)

  const enrichedEvents = events
    .filter(e => enriched.get(e.title)?.category !== 'skip')
    .map(e => {
      const entry = enriched.get(e.title)
      return { ...e, title: entry?.title ?? e.title, description: entry?.description ?? e.description }
    })

  log(`  ${enrichedEvents.length} upcoming`, enrichedEvents.length > 0 ? 'success' : 'muted')
  return { events: enrichedEvents, trucks: [] }
}
