/**
 * tribe-rss — WordPress / The Events Calendar RSS feed crawler.
 *
 * Many WordPress sites that use Tribe Events Calendar behind Cloudflare still expose
 * their RSS feed at /feed/?post_type=tribe_events without bot protection. Each <item>
 * carries the event start datetime in <pubDate>. WordPress stores the local time as
 * if it were UTC (offset +0000), so we extract date/time directly from the UTC fields.
 */

import Anthropic from '@anthropic-ai/sdk'
import type { SourceConfig, SourceResult, LogFn, ParsedEvent } from '@/lib/crawlerTypes'
import { enrichEvents } from './_enrich'

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

const MONTH_MAP: Record<string, string> = {
  Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
  Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
}

/**
 * Parse an RFC 2822 pubDate string into a YYYY-MM-DD date and HH:MM:SS time.
 * WordPress Tribe Events stores the local event start time with a +0000 offset,
 * so we extract the digits directly rather than doing a UTC→local conversion.
 *
 * Example: "Wed, 23 Dec 2026 18:30:00 +0000" → { date: "2026-12-23", time: "18:30:00" }
 */
function parsePubDate(pubDate: string): { date: string; time: string | null } | null {
  // "Wed, 23 Dec 2026 18:30:00 +0000"
  const m = pubDate.trim().match(/(\d{1,2})\s+(\w{3})\s+(\d{4})\s+(\d{2}):(\d{2}):(\d{2})/)
  if (!m) return null
  const [, day, mon, year, hh, mm, ss] = m
  const month = MONTH_MAP[mon]
  if (!month) return null
  const date = `${year}-${month}-${day.padStart(2, '0')}`
  const time = `${hh}:${mm}:${ss}`
  return { date, time: time === '00:00:00' ? null : time }
}

/** Extract text content from a CDATA or plain XML text node. */
function extractText(block: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?(.*?)(?:\\]\\]>)?<\\/${tag}>`, 's')
  const m = block.match(re)
  if (!m) return ''
  return m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

function parseRssItems(xml: string, today: string): ParsedEvent[] {
  const events: ParsedEvent[] = []
  // Split on <item> boundaries
  const itemRe = /<item>([\s\S]*?)<\/item>/g
  let match: RegExpExecArray | null
  while ((match = itemRe.exec(xml)) !== null) {
    const block = match[1]
    const title = extractText(block, 'title')
    if (!title) continue

    const pubDateRaw = extractText(block, 'pubDate')
    if (!pubDateRaw) continue

    const parsed = parsePubDate(pubDateRaw)
    if (!parsed || parsed.date < today) continue

    const descHtml = extractText(block, 'description')
    // Strip the boilerplate "The post X appeared first on Y." trailer
    const description = descHtml
      ? descHtml.replace(/The post .+? appeared first on .+?\.$/, '').trim() || null
      : null

    events.push({
      title,
      date: parsed.date,
      start_time: parsed.time,
      end_time: null,
      description,
      cost: 0,
    })
  }
  return events
}

export async function fetchTribeRss(
  config: Extract<SourceConfig, { type: 'tribe-rss' }>,
  today: string,
  log: LogFn,
  anthropic: Anthropic,
): Promise<SourceResult> {
  const base = config.siteBase.replace(/\/$/, '')
  const feedUrl = config.venueSlug
    ? `${base}/feed/?post_type=tribe_events&venue=${encodeURIComponent(config.venueSlug)}`
    : `${base}/feed/?post_type=tribe_events`

  log(`Fetching Tribe Events RSS feed: ${feedUrl}…`)
  const res = await fetch(feedUrl, { headers: HEADERS, signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching RSS feed`)
  const xml = await res.text()
  log(`  got ${xml.length.toLocaleString()} chars`, 'muted')

  const rawEvents = parseRssItems(xml, today)
  log(`  ${rawEvents.length} upcoming event(s) found in feed`, rawEvents.length > 0 ? 'success' : 'muted')

  if (rawEvents.length === 0) return { events: [], trucks: [] }

  const uniqueNames = [...new Set(rawEvents.map(e => e.title))]
  log(`Enriching ${uniqueNames.length} unique event name(s) with Claude…`)
  const enriched = await enrichEvents(uniqueNames, anthropic)

  const events = rawEvents
    .filter(e => enriched.get(e.title)?.category !== 'skip')
    .map(e => {
      const entry = enriched.get(e.title)
      return {
        ...e,
        title: entry?.title ?? e.title,
        description: entry?.description ?? e.description,
      }
    })

  log(`  ${events.length} event(s) ready to sync`, events.length > 0 ? 'success' : 'muted')
  return { events, trucks: [] }
}
