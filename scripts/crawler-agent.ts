#!/usr/bin/env node
/**
 * Hoppenings Crawler Discovery Agent
 *
 * Uses Claude Sonnet as the orchestration brain to automatically discover,
 * test, and validate a working SourceConfig for any brewery website.
 * Runs an agentic loop — probing endpoints, analyzing HTML, testing configs —
 * until it confirms events are found or exhausts all options.
 *
 * Usage:
 *   npx tsx scripts/crawler-agent.ts --url URL [--name "Brewery Name"] [--id UUID]
 *
 * Required env vars (in .env.local or environment):
 *   ANTHROPIC_API_KEY
 *
 * Examples:
 *   npx tsx scripts/crawler-agent.ts \
 *     --url https://www.bristolbrewing.com/events/ \
 *     --name "Bristol Brewing Company" \
 *     --id 3d0bd190-4af7-48c7-8609-f63b9e08abe8
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'

// ── Load .env.local ───────────────────────────────────────────────────────────
try {
  const raw = readFileSync(join(process.cwd(), '.env.local'), 'utf-8')
  for (const line of raw.split('\n')) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/)
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["'](.*)["']$/, '$1')
    }
  }
} catch { /* env already set */ }

// ── CLI args ──────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2)
function getArg(flag: string): string | undefined {
  const i = argv.indexOf(flag)
  return i >= 0 ? argv[i + 1] : undefined
}

const URL_ARG = getArg('--url')
const NAME_ARG = getArg('--name') ?? 'Unknown Brewery'
const ID_ARG = getArg('--id') ?? '(no-id)'

if (!URL_ARG) {
  console.error(
    'Usage: npx tsx scripts/crawler-agent.ts --url URL [--name "Name"] [--id UUID]'
  )
  process.exit(1)
}

if (!process.env.ANTHROPIC_API_KEY) {
  console.error('ANTHROPIC_API_KEY is required')
  process.exit(1)
}

// ── Shared browser headers ────────────────────────────────────────────────────
const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Cache-Control': 'no-cache',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
}

const JSON_HEADERS: Record<string, string> = {
  ...BROWSER_HEADERS,
  Accept: 'application/json, */*;q=0.8',
}

// ── Tool implementations ──────────────────────────────────────────────────────

type FetchResult = {
  url: string
  status: number
  contentType: string
  /** First 15 KB, focused on event-rich regions when possible. */
  body: string
  error?: string
}

/** Fetch a URL and return a smart excerpt. Always includes the page header (nav links). */
async function implFetchUrl(url: string, asJson = false): Promise<FetchResult> {
  try {
    const res = await fetch(url, {
      headers: asJson ? JSON_HEADERS : BROWSER_HEADERS,
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    })
    const contentType = res.headers.get('content-type') ?? ''
    const full = await res.text()

    if (contentType.includes('json') || asJson) {
      return { url, status: res.status, contentType, body: full.slice(0, 20_000) }
    }

    const header = full.slice(0, 3_000)
    const eventKeywords = [
      'tribe-events', 'tribe_events', 'events-list', 'eventlist', 'event-title',
      'upcoming-events', 'calendar', 'live-music', 'squarespace',
      'wixsite', 'elfsight', 'google.com/calendar', 'ical', '.ics',
    ]
    let eventStart = -1
    for (const kw of eventKeywords) {
      const idx = full.toLowerCase().indexOf(kw)
      if (idx !== -1) { eventStart = Math.max(0, idx - 2_000); break }
    }
    const body = eventStart > 3_000
      ? header + '\n<!-- ... -->\n' + full.slice(eventStart, eventStart + 12_000)
      : full.slice(0, 15_000)
    return { url, status: res.status, contentType, body }
  } catch (err) {
    return { url, status: -1, contentType: '', body: '', error: String(err) }
  }
}

/** Extract and rank event-relevant links from HTML. */
function implFindEventLinks(html: string, pageUrl: string) {
  let base: URL
  try { base = new URL(pageUrl) } catch { return { links: [] } }

  const linkRe = /<a\s[^>]*?href=(["'])([^"'\s>]+)\1[^>]*>([\s\S]*?)<\/a>/gi
  const EVENT_KEYWORDS = [
    'event', 'calendar', 'schedule', 'entertainment', 'live', 'music',
    'happenings', 'tap', 'taproom', 'upcoming', 'show', 'trivia', 'bingo',
    'what', 'going-on', 'going on',
  ]

  const seen = new Set<string>()
  const links: Array<{ url: string; text: string; score: number }> = []

  let match: RegExpExecArray | null
  while ((match = linkRe.exec(html)) !== null) {
    const raw = match[2]
    const text = match[3].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    let resolved: string
    try {
      const u = new URL(raw, base.origin + base.pathname)
      if (u.hostname !== base.hostname) continue
      resolved = u.href
    } catch { continue }
    if (seen.has(resolved)) continue
    seen.add(resolved)
    const haystack = (resolved + ' ' + text).toLowerCase()
    const score = EVENT_KEYWORDS.reduce((s, kw) => s + (haystack.includes(kw) ? 1 : 0), 0)
    if (score > 0 || text.length > 0) links.push({ url: resolved, text, score })
  }

  links.sort((a, b) => b.score - a.score || a.url.localeCompare(b.url))
  return { links: links.slice(0, 15) }
}

type ExtractResult = {
  eventsFound: number
  sample: Array<{ title: string; date: string; time?: string }>
  confidence: 'high' | 'medium' | 'low' | 'none'
}

/** Use Claude Haiku to extract events from an HTML snippet. */
async function implExtractEvents(
  html: string,
  url: string,
  anthropic: Anthropic
): Promise<ExtractResult> {
  // Find the richest event region
  const keywords = ['event', 'calendar', 'upcoming', 'schedule', 'live music', 'trivia', 'bingo']
  let excerpt = html
  for (const kw of keywords) {
    const idx = html.toLowerCase().indexOf(kw)
    if (idx !== -1) {
      const s = Math.max(0, idx - 500)
      excerpt = html.slice(s, s + 20_000)
      break
    }
  }

  const today = new Date().toISOString().slice(0, 10)
  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1500,
    messages: [
      {
        role: 'user',
        content:
          `Extract upcoming events (on or after ${today}) from this HTML from ${url}.\n` +
          `Return JSON: {"events":[{"title":"...","date":"YYYY-MM-DD","time":"HH:MM or null"}],"confidence":"high|medium|low|none"}\n` +
          `Use "none" if you cannot find any real events (not just nav/links). No markdown.\n\n` +
          `HTML:\n${excerpt}`,
      },
    ],
  })

  const raw =
    response.content[0]?.type === 'text' ? response.content[0].text.trim() : '{}'
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    const parsed = JSON.parse(cleaned) as {
      events?: Array<{ title: string; date: string; time?: string }>
      confidence?: string
    }
    const events = Array.isArray(parsed.events) ? parsed.events : []
    const confidence = (['high', 'medium', 'low', 'none'] as const).includes(
      parsed.confidence as never
    )
      ? (parsed.confidence as 'high' | 'medium' | 'low' | 'none')
      : events.length > 0
      ? 'medium'
      : 'none'
    return { eventsFound: events.length, sample: events.slice(0, 5), confidence }
  } catch {
    return { eventsFound: 0, sample: [], confidence: 'none' }
  }
}

// ── Tool definitions for Claude ───────────────────────────────────────────────

const TOOLS: Anthropic.Tool[] = [
  {
    name: 'fetch_url',
    description:
      'Fetch any URL with browser-like headers. Returns HTTP status, content-type, and up to 15 KB of response body ' +
      '(focused on event-rich regions in HTML). ' +
      'Use this to: load the events page, probe API endpoints (Tribe REST, Squarespace, etc.), check for iCal feeds.',
    input_schema: {
      type: 'object' as const,
      properties: {
        url: { type: 'string', description: 'Full URL to fetch' },
        as_json: {
          type: 'boolean',
          description: 'Set true when fetching a JSON API endpoint (uses Accept: application/json headers)',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'find_event_links',
    description:
      'Scan HTML for links that might lead to an events, calendar, or schedule page. ' +
      'Returns up to 15 candidate URLs ranked by event-relevance. ' +
      'Use this when the starting URL is a homepage — navigate to the right page first.',
    input_schema: {
      type: 'object' as const,
      properties: {
        html: { type: 'string' },
        page_url: { type: 'string', description: 'The URL that produced this HTML' },
      },
      required: ['html', 'page_url'],
    },
  },
  {
    name: 'extract_events',
    description:
      'Use Claude Haiku to extract upcoming events from HTML. Returns the number found, a sample, and a confidence level. ' +
      'Call this after fetch_url returns HTML to verify that actual event data is present before declaring success.',
    input_schema: {
      type: 'object' as const,
      properties: {
        html: {
          type: 'string',
          description: 'The HTML body returned by fetch_url (can be truncated)',
        },
        url: { type: 'string', description: 'Source URL for context' },
      },
      required: ['html', 'url'],
    },
  },
  {
    name: 'report_success',
    description:
      'Report a confirmed working SourceConfig. Only call this after extract_events has returned confidence=high or medium ' +
      'with at least 1 event.',
    input_schema: {
      type: 'object' as const,
      properties: {
        config: {
          type: 'object' as const,
          description: 'The complete SourceConfig object',
        },
        events_found: { type: 'number' },
        sample_titles: {
          type: 'array',
          items: { type: 'string' },
          description: 'Up to 5 sample event titles',
        },
        notes: {
          type: 'string',
          description: 'Any caveats or setup notes for this config',
        },
      },
      required: ['config', 'events_found'],
    },
  },
  {
    name: 'lookup_brewery',
    description:
      'Search the Hoppenings database for breweries by name and optional region. ' +
      'Returns matching brewery rows with id, name, region, location, and website. ' +
      'Use this to find the UUID of a brewery so you can include it in the config snippet, ' +
      'or to discover other locations of the same brewery chain.',
    input_schema: {
      type: 'object' as const,
      properties: {
        name: { type: 'string', description: 'Brewery name or partial name to search for (case-insensitive)' },
        region: { type: 'string', description: 'Optional region to narrow results (e.g. "Colorado Springs", "Denver")' },
      },
      required: ['name'],
    },
  },
  {
    name: 'report_failure',
    description:
      'Report that no working config could be found after exhausting approaches.',
    input_schema: {
      type: 'object' as const,
      properties: {
        reason: { type: 'string' },
        approaches_tried: {
          type: 'array',
          items: { type: 'string' },
        },
        suggestion: {
          type: 'string',
          description: 'What a human could do to unblock this',
        },
      },
      required: ['reason'],
    },
  },
]

// ── System prompt ─────────────────────────────────────────────────────────────

const SYSTEM = `You are a web crawler discovery agent for Hoppenings, a brewery events platform.
Your job: given a brewery website URL, discover and validate a working SourceConfig that enables automated event extraction.

─── AVAILABLE SOURCE TYPES ────────────────────────────────────────────────────
Each type maps to an existing fetcher. Choose the most specific that fits.

1. html-page       { type, pageUrl }
   When: events are statically/SSR rendered in page HTML
   GoDaddy, basic HTML pages, Shopify /pages/events, etc.
   Test: fetch_url the page, then extract_events to confirm events appear

2. tribe           { type, pageUrl }
   When: WordPress + The Events Calendar plugin
   Detection: probe GET {origin}/wp-json/tribe/events/v1/events — 200 + JSON with "events" array → it works
   Falls back to HTML scrape if REST API blocked

3. tribe-rss       { type, siteBase, venueSlug? }
   When: Tribe site where REST and HTML are Cloudflare-blocked; RSS might still work
   Test: GET {siteBase}/feed/?post_type=tribe_events — look for <item> tags

4. ical            { type, pageUrl, calendarIndex }
   When: page has iCal embed (look for <link type="text/calendar"> or *.ics URLs)
   calendarIndex: 0-based index of which calendar iframe on the page
   SPECIAL — Wix→Google Calendar variant:
   Some Wix sites embed Google Calendars via iframe wrappers. The calendar ID is NOT in the page HTML.
   1. Find: href="https://siteassets.parastorage.com/...thunderbolt-features..." id="features_..." (not masterPage)
   2. Fetch that URL — it's a large JSON blob
   3. Extract all "filesusr.com/html/..." wrapper URLs in order
   4. Fetch each wrapper and find "calendar.google.com/calendar/embed?src=CALENDAR_ID"
   5. URL-decode the src param — that's the Google Calendar ID
   6. Build iCal URL: https://calendar.google.com/calendar/ical/{encodeURIComponent(calendarId)}/public/basic.ics
   7. Use type: ical, pageUrl = original Wix page, calendarIndex = 0 for first, 1 for second, etc.
   One Wix page can embed multiple calendars (one per brewery location) — each needs its own config entry.

5. squarespace     { type, siteBase, collectionId, crumbPage, locationHint?, foodTrucks? }
   When: Squarespace site. Detection: "squarespace.com" in scripts
   collectionId: hex UUID found in page HTML near "collectionId" key
   crumbPage: usually the events page URL
   Test: GET {siteBase}/api/open/GetItemsByMonth?month=MM-YYYY&collectionId=...

6. google-calendar { type, calendarIds: string[] }
   When: Google Calendar iframes embedded on page
   Detection: "calendar.google.com/calendar/embed?src=" in HTML
   Extract calendarId from the src param (URL-decoded)

7. elfsight        { type, widgetId, pageUrl }
   When: Elfsight widget on page
   Detection: "elfsight-app" class with data-elfsight-app-lazy or app-id attribute
   widgetId: the UUID from the widget embed code

8. wix-ssr         { type, pageUrl }
   When: Wix website AND events are SSR-rendered in the page HTML
   Detection: "wixstatic.com" in HTML AND extract_events finds events directly in the page
   If wixstatic.com is detected but extract_events finds nothing, try the Wix→iCal variant above

8c. ical (JetEngine + WordPress → Google Calendar variant)
   When: WordPress site where Tribe REST returns 404 AND "jet-engine" or "JetEngine" in page HTML
   JetEngine renders events dynamically via Elementor — HTML scraping will NOT work. Strategy:
   1. Fetch pages list: GET {origin}/wp-json/wp/v2/pages?per_page=20&_fields=id,slug,title,link
   2. Find pages with "app", "events", or "food-truck" in the slug
   3. Fetch each one's RENDERED content via REST: GET {origin}/wp-json/wp/v2/pages/{id}?_fields=content,title
      (this returns server-rendered HTML even for dynamic Elementor pages)
   4. Search that content for "calendar.google.com/calendar/embed?src=" — URL-decode the src param
   5. Build iCal: https://calendar.google.com/calendar/ical/{encodeURIComponent(calendarId)}/public/basic.ics
   6. Use type: ical, pageUrl = the app/events page URL, calendarIndex = 0
   Multi-location chains may have one app page per location — fetch ALL of them and report each brewery separately.

9. popmenu         { type, siteBase, sectionId, operationId }
   When: PopMenu-powered brewery site
   Detection: "popmenu.com" in scripts
   Requires network inspection to get sectionId + operationId — if detected, report_failure with suggestion to inspect

─── NAVIGATION ────────────────────────────────────────────────────────────────
The starting URL may be a homepage. Navigate to find the events page:
1. fetch_url the starting URL
2. If the page clearly shows events → extract_events, then report_success
3. If not, call find_event_links to get ranked candidate links from the navigation
4. fetch_url the most promising candidate (highest score / most event-relevant text/href)
5. Repeat until you find the events page or exhaust candidates
6. As a last resort try: /events, /calendar, /schedule, /whats-on, /entertainment

─── CRAWLER STRATEGY (once on the events page) ────────────────────────────────
1. If 403: try tribe-rss, then report_failure
2. Identify platform from HTML patterns (scripts, classes, meta tags)
3. Try most specific source type first, fall back to html-page
4. For tribe: always probe the REST API first
5. For squarespace: search for "collectionId" in the HTML
6. For google-calendar: collect ALL "calendar.google.com/calendar/embed?src=" occurrences — a brewery may embed multiple calendars; put all calendar IDs into the calendarIds array
7. For wix sites: try extract_events first; if events are SSR-rendered use wix-ssr; if not, try the Wix→iCal pattern
8. For JetEngine/WordPress (Tribe 404): immediately fetch the pages list via REST API, find app/event pages,
   fetch their CONTENT via REST (not HTML), and look for Google Calendar embeds.
   Do NOT waste iterations scraping HTML on JetEngine sites — content is always dynamically rendered.
9. Always call extract_events to verify before report_success (for ical: verify .ics URL returns data instead)
10. Max 3 HTML fetch attempts at different URLs before switching to REST API strategy`

// ── Agent loop ────────────────────────────────────────────────────────────────

type BreweryRow = { id: string; name: string; region: string | null; location: string | null; website: string | null }

async function implLookupBrewery(name: string, region?: string): Promise<BreweryRow[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.service_role ?? process.env.SERVICE_ROLE
  if (!url || !key) return []
  const db = createClient(url, key)
  let query = db.from('breweries').select('id, name, Region, location, website').ilike('name', `%${name}%`)
  if (region) query = query.ilike('Region', `%${region}%`)
  const { data } = await query.limit(10)
  return (data ?? []).map((r: Record<string, unknown>) => ({
    id: r.id as string,
    name: r.name as string,
    region: r.Region as string | null,
    location: r.location as string | null,
    website: r.website as string | null,
  }))
}

async function runAgent(url: string, breweryName: string, breweryId: string) {
  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })

  const userMessage =
    `Brewery: ${breweryName}\n` +
    `UUID: ${breweryId}\n` +
    `Events URL: ${url}\n\n` +
    `Discover a working SourceConfig. Probe the site, verify events are found, then call report_success.`

  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: userMessage }]

  console.log(`\n${'─'.repeat(60)}`)
  console.log(`🍺 Crawler Agent — ${breweryName}`)
  console.log(`   URL: ${url}`)
  console.log(`   ID:  ${breweryId}`)
  console.log(`${'─'.repeat(60)}\n`)

  let done = false
  let iterations = 0
  const MAX_ITERATIONS = 20

  while (!done && iterations < MAX_ITERATIONS) {
    iterations++

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 2000,
      system: SYSTEM,
      tools: TOOLS,
      messages,
    })

    messages.push({ role: 'assistant', content: response.content })

    const toolResults: Anthropic.ToolResultBlockParam[] = []

    for (const block of response.content) {
      if (block.type === 'text' && block.text.trim()) {
        console.log(`💬 ${block.text.trim()}`)
      }

      if (block.type !== 'tool_use') continue

      const { name, id, input } = block
      const inp = input as Record<string, unknown>

      let resultPayload: unknown

      // ── fetch_url ──────────────────────────────────────────────────────────
      if (name === 'fetch_url') {
        const fetchUrl = inp.url as string
        const asJson = Boolean(inp.as_json)
        process.stdout.write(`  → fetch ${fetchUrl} ${asJson ? '(JSON)' : ''}… `)
        const r = await implFetchUrl(fetchUrl, asJson)
        if (r.error) {
          console.log(`ERROR: ${r.error}`)
        } else {
          console.log(`${r.status} · ${r.contentType.split(';')[0].trim()} · ${r.body.length} chars`)
        }
        resultPayload = {
          url: r.url,
          status: r.status,
          contentType: r.contentType,
          body: r.body,
          error: r.error,
        }
      }

      // ── find_event_links ───────────────────────────────────────────────────
      else if (name === 'find_event_links') {
        process.stdout.write(`  → find_event_links on ${inp.page_url}… `)
        const r = implFindEventLinks(inp.html as string, inp.page_url as string)
        console.log(`${r.links.length} candidate(s)`)
        r.links.slice(0, 5).forEach(l =>
          console.log(`     [${l.score}] ${l.text || '(no text)'} → ${l.url}`)
        )
        resultPayload = r
      }

      // ── extract_events ─────────────────────────────────────────────────────
      else if (name === 'extract_events') {
        process.stdout.write(`  → extract_events from ${inp.url}… `)
        const r = await implExtractEvents(inp.html as string, inp.url as string, anthropic)
        console.log(`${r.eventsFound} event(s) · confidence=${r.confidence}`)
        for (const e of r.sample) {
          console.log(`     • ${e.title} (${e.date}${e.time ? ' ' + e.time : ''})`)
        }
        resultPayload = r
      }

      // ── lookup_brewery ─────────────────────────────────────────────────────
      else if (name === 'lookup_brewery') {
        const q = inp.name as string
        const region = inp.region as string | undefined
        process.stdout.write(`  → lookup_brewery "${q}"${region ? ` in ${region}` : ''}… `)
        const rows = await implLookupBrewery(q, region)
        console.log(`${rows.length} match(es)`)
        rows.forEach(r => console.log(`     ${r.id} · ${r.name} · ${r.region ?? 'no region'}`))
        resultPayload = { matches: rows }
      }

      // ── report_success ─────────────────────────────────────────────────────
      else if (name === 'report_success') {
        done = true
        console.log('\n✅  SUCCESS — Working config found!\n')
        console.log('Add this to BREWERY_CRAWLERS in components/BreweriesEventsRegionContent.tsx:\n')
        console.log('─'.repeat(60))
        console.log(`  // ${breweryName}`)
        const configStr = JSON.stringify(inp.config, null, 2)
          .split('\n')
          .join('\n  ')
        console.log(`  '${breweryId}': ${configStr},`)
        console.log('─'.repeat(60))
        if (inp.notes) console.log(`\nNotes: ${inp.notes}`)
        console.log(`\nEvents confirmed: ${inp.events_found}`)
        if (Array.isArray(inp.sample_titles) && inp.sample_titles.length > 0) {
          console.log('Sample events:')
          ;(inp.sample_titles as string[]).forEach(t => console.log(`  • ${t}`))
        }
        resultPayload = { ok: true }
      }

      // ── report_failure ─────────────────────────────────────────────────────
      else if (name === 'report_failure') {
        done = true
        console.log('\n❌  Could not find a working crawler config.\n')
        console.log(`Reason: ${inp.reason}`)
        if (Array.isArray(inp.approaches_tried) && inp.approaches_tried.length > 0) {
          console.log(`Tried: ${(inp.approaches_tried as string[]).join(', ')}`)
        }
        if (inp.suggestion) {
          console.log(`\nSuggestion: ${inp.suggestion}`)
        }
        resultPayload = { ok: true }
      }

      else {
        resultPayload = { error: `Unknown tool: ${name}` }
      }

      toolResults.push({
        type: 'tool_result',
        tool_use_id: id,
        content: JSON.stringify(resultPayload),
      })
    }

    if (toolResults.length > 0) {
      messages.push({ role: 'user', content: toolResults })
    } else if (response.stop_reason === 'end_turn') {
      done = true
    }
  }

  if (!done) {
    console.log(`\n⚠️  Reached max iterations (${MAX_ITERATIONS}) without a result.`)
  }

  console.log()
}

// ── Run ───────────────────────────────────────────────────────────────────────
runAgent(URL_ARG, NAME_ARG, ID_ARG).catch(err => {
  console.error('Agent error:', err)
  process.exit(1)
})
