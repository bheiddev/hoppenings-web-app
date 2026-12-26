import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { verifyAdmin, makeEventStream } from '@/lib/crawlerUtils'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import type { SyncEvent } from '@/lib/crawlerTypes'

export const maxDuration = 120

// ── Shared browser headers ────────────────────────────────────────────────────

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Cache-Control': 'no-cache',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
}

// ── Tool: fetch_url ───────────────────────────────────────────────────────────

async function toolFetchUrl(url: string, asJson: boolean) {
  try {
    const headers = asJson
      ? { ...BROWSER_HEADERS, Accept: 'application/json, */*;q=0.8' }
      : BROWSER_HEADERS
    const res = await fetch(url, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    })
    const contentType = res.headers.get('content-type') ?? ''
    const full = await res.text()

    if (contentType.includes('json') || asJson) {
      return { url, status: res.status, contentType, body: full.slice(0, 20_000) }
    }

    // If the page is HTML, prefer content after <body> to avoid CSS-heavy <head> blocks
    // consuming the entire window (common on GoDaddy/website-builder sites).
    const lower = full.toLowerCase()
    const bodyTagIdx = lower.indexOf('<body')
    const contentStart = bodyTagIdx > 0 ? bodyTagIdx : 0
    const content = full.slice(contentStart)

    const header = full.slice(0, 2_000) // keep a small nav header for link discovery
    const eventKeywords = [
      'tribe-events', 'tribe_events', 'events-list', 'eventlist', 'event-title',
      'upcoming-events', 'calendar', 'live-music', 'squarespace', 'wixsite',
      'elfsight', 'google.com/calendar', 'ical', '.ics',
    ]
    let eventStart = -1
    for (const kw of eventKeywords) {
      const idx = content.toLowerCase().indexOf(kw)
      if (idx !== -1) { eventStart = Math.max(0, idx - 2_000); break }
    }
    const body = eventStart > 0
      ? header + '\n<!-- ... -->\n' + content.slice(eventStart, eventStart + 12_000)
      : header + '\n<!-- ... -->\n' + content.slice(0, 13_000)
    return { url, status: res.status, contentType, body }
  } catch (err) {
    return { url, status: -1, contentType: '', body: '', error: String(err) }
  }
}

// ── Tool: find_event_links ────────────────────────────────────────────────────

function toolFindEventLinks(html: string, pageUrl: string) {
  let base: URL
  try { base = new URL(pageUrl) } catch { return { links: [] } }

  // Extract all <a href> tags with their link text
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

    // Resolve to absolute URL, same origin only
    let resolved: string
    try {
      const u = new URL(raw, base.origin + base.pathname)
      if (u.hostname !== base.hostname) continue
      resolved = u.href
    } catch { continue }

    if (seen.has(resolved)) continue
    seen.add(resolved)

    // Score by how event-relevant the href + text are
    const haystack = (resolved + ' ' + text).toLowerCase()
    const score = EVENT_KEYWORDS.reduce((s, kw) => s + (haystack.includes(kw) ? 1 : 0), 0)
    if (score > 0 || text.length > 0) {
      links.push({ url: resolved, text, score })
    }
  }

  // Return top 15 by score, then alphabetically
  links.sort((a, b) => b.score - a.score || a.url.localeCompare(b.url))
  return { links: links.slice(0, 15) }
}

// ── Tool: extract_events ──────────────────────────────────────────────────────

async function toolExtractEvents(html: string, url: string, anthropic: Anthropic) {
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
    messages: [{
      role: 'user',
      content:
        `Extract upcoming events (on or after ${today}) from this HTML from ${url}.\n` +
        `Return JSON: {"events":[{"title":"...","date":"YYYY-MM-DD"}],"confidence":"high|medium|low|none"}\n` +
        `Use "none" if you cannot find real events. No markdown.\n\nHTML:\n${excerpt}`,
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '{}'
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    const parsed = JSON.parse(cleaned) as {
      events?: Array<{ title: string; date: string }>
      confidence?: string
    }
    const events = Array.isArray(parsed.events) ? parsed.events : []
    const confidence = (['high', 'medium', 'low', 'none'] as const).includes(parsed.confidence as never)
      ? (parsed.confidence as 'high' | 'medium' | 'low' | 'none')
      : events.length > 0 ? 'medium' : 'none'
    return { eventsFound: events.length, sample: events.slice(0, 5), confidence }
  } catch {
    return { eventsFound: 0, sample: [], confidence: 'none' as const }
  }
}

// ── Tool definitions ──────────────────────────────────────────────────────────

const TOOLS: Anthropic.Tool[] = [
  {
    name: 'fetch_url',
    description:
      'Fetch any URL with browser-like headers. Returns HTTP status, content-type, and up to 15 KB of body ' +
      '(focused on event-rich regions in HTML). Use to load event pages and probe API endpoints.',
    input_schema: {
      type: 'object' as const,
      properties: {
        url: { type: 'string' },
        as_json: { type: 'boolean', description: 'Set true for JSON API endpoints' },
      },
      required: ['url'],
    },
  },
  {
    name: 'find_event_links',
    description:
      'Scan HTML for links that might lead to an events, calendar, or schedule page. ' +
      'Returns up to 15 candidate URLs ranked by event-relevance. ' +
      'Use this when the starting URL is a homepage or non-events page — navigate to the right page before extracting.',
    input_schema: {
      type: 'object' as const,
      properties: {
        html: { type: 'string', description: 'HTML from fetch_url' },
        page_url: { type: 'string', description: 'The URL that produced this HTML (used to resolve relative links)' },
      },
      required: ['html', 'page_url'],
    },
  },
  {
    name: 'extract_events',
    description:
      'Use Claude Haiku to extract upcoming events from HTML. Returns count, sample, and confidence. ' +
      'Always call this to verify events are present before reporting success.',
    input_schema: {
      type: 'object' as const,
      properties: {
        html: { type: 'string' },
        url: { type: 'string' },
      },
      required: ['html', 'url'],
    },
  },
  {
    name: 'report_success',
    description:
      'Report a confirmed working SourceConfig. Only call after extract_events returned confidence=high or medium.',
    input_schema: {
      type: 'object' as const,
      properties: {
        config: { type: 'object' as const, description: 'Complete SourceConfig object' },
        events_found: { type: 'number' },
        sample_titles: { type: 'array', items: { type: 'string' } },
        notes: { type: 'string' },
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
    description: 'Report that no working config could be found.',
    input_schema: {
      type: 'object' as const,
      properties: {
        reason: { type: 'string' },
        approaches_tried: { type: 'array', items: { type: 'string' } },
        suggestion: { type: 'string' },
      },
      required: ['reason'],
    },
  },
]

// ── System prompt ─────────────────────────────────────────────────────────────

const SYSTEM = `You are a web crawler discovery agent for Hoppenings, a brewery events platform.
Find a working SourceConfig for a brewery website that enables automated event extraction.

AVAILABLE SOURCE TYPES:
1. html-page       { type, pageUrl }
   GoDaddy, Shopify, basic SSR pages. Test: fetch + extract_events confirms events.

2. tribe           { type, pageUrl }
   WordPress + The Events Calendar plugin.
   Always probe: GET {origin}/wp-json/tribe/events/v1/events?per_page=5 — if 200 + "events" array → use tribe.

3. tribe-rss       { type, siteBase, venueSlug? }
   For Tribe sites blocked by Cloudflare. Test: GET {siteBase}/feed/?post_type=tribe_events

4. ical            { type, pageUrl, calendarIndex }
   Look for <link type="text/calendar"> or .ics URLs. calendarIndex = 0 unless multiple found.

5. squarespace     { type, siteBase, collectionId, crumbPage }
   Detection: "squarespace.com" in scripts. collectionId is a hex string near "collectionId" in HTML.

6. google-calendar { type, calendarIds: string[] }
   Detection: "calendar.google.com/calendar/embed?src=" in HTML. Extract + URL-decode the src param.

7. elfsight        { type, widgetId, pageUrl }
   Detection: "elfsight-app" class with app-id UUID attribute.

8. wix-ssr         { type, pageUrl }
   Detection: "wixstatic.com" in HTML AND events are SSR-rendered in the page HTML.
   Test with extract_events first — if events are present, use wix-ssr.

8b. ical (Wix→Google Calendar variant)
   Some Wix sites embed Google Calendars via iframe wrappers instead of SSR-rendering events.
   Detection: "wixstatic.com" in HTML but extract_events finds no events.
   The calendar ID is NOT in the page HTML — it's buried in Wix's features prefetch JSON:
   1. In the page HTML, find: href="https://siteassets.parastorage.com/...thunderbolt-features..." id="features_..."
      (exclude id="features_masterPage")
   2. Fetch that URL — it's a large JSON blob
   3. Extract all "filesusr.com/html/..." wrapper URLs in the order they appear
   4. Fetch each wrapper HTML and look for "calendar.google.com/calendar/embed?src=CALENDAR_ID"
   5. URL-decode the src param — that's the Google Calendar ID
   6. Build the iCal URL: https://calendar.google.com/calendar/ical/{encodeURIComponent(calendarId)}/public/basic.ics
   7. Use ical type with pageUrl = the original Wix page, calendarIndex = 0 for first calendar, 1 for second, etc.
   Note: a single Wix page may embed multiple calendars (one per brewery location).

8c. ical (JetEngine + WordPress → Google Calendar variant)
   Detection: WordPress site (wp-json available) + no Tribe Events API (tribe REST returns 404)
   + "jet-engine" or "JetEngine" or "jet_engine" in page HTML.
   JetEngine sites display events via dynamic Elementor listing grids that are not accessible
   via HTML scraping or standard REST endpoints. Strategy:
   1. Fetch the WordPress pages list: GET {origin}/wp-json/wp/v2/pages?per_page=20&_fields=id,slug,title,link
   2. Find pages with "app", "events", or "food-truck" in the slug — these are mobile-friendly
      event pages with simpler rendered content
   3. For EACH promising page found, fetch its full rendered HTML via REST:
      GET {origin}/wp-json/wp/v2/pages/{id}?_fields=content,title
      This returns server-rendered HTML even for Elementor/JetEngine pages.
   4. Search the rendered content for "calendar.google.com/calendar/embed?src=" — URL-decode
      the src param to get the Google Calendar ID
   5. Build the iCal URL: https://calendar.google.com/calendar/ical/{encodeURIComponent(id)}/public/basic.ics
   6. Use ical type with pageUrl = the app/events page URL, calendarIndex = 0
   Note: multi-location chains may have one app page per location, each with its own calendar.
   Fetch ALL app/event pages to collect all calendar IDs; report each brewery separately.

8d. wix-events-sitemap  { type, siteBase }
   For Wix sites using the native Wix Events TPA app (detected by "wix-seo-events-list-component-index"
   or "wix-seo-events-page-index" in HTML). Events are client-side rendered but Wix publishes an
   event-pages sitemap at {origin}/event-pages-sitemap.xml with links to each event detail page,
   which contain JSON-LD structured data (schema.org Event) with dates, times, and descriptions.
   Strategy:
   1. fetch_url {origin}/event-pages-sitemap.xml — confirm it exists and has /event-details/ URLs
   2. If it has events → report_success with { type: "wix-events-sitemap", siteBase: origin }
   3. If the sitemap is missing or empty → report_failure (no accessible event data)
   NOTE: The pre-check in the route handler already handles this automatically for detected TPA sites.
   Only use this strategy if the agent reaches a Wix TPA site on its own.

8e. DEAD-END: Native Wix Events TPA with no sitemap — report_failure
   Detection (any ONE of these is sufficient):
   - "wix-seo-events-list-component-index" or "wix-seo-events-page-index" appears in the page HTML
   - The manage.wix.com metasite API reveals appId "140603ad-af8d-84a5-2c80-a0f60cb47351" (Wix Events app)
   These indicate the native Wix Events app (TPA). The route handler's pre-check already handles this
   automatically. If you encounter it in the agent loop, use strategy 8d above (check the sitemap first).

9. playwright-render  { type, pageUrl, waitForSelector? }
   For sites where the calendar is fully client-side rendered and no API or feed is accessible
   (e.g. GoDaddy Website Builder with widget-calendar). A headless browser renders the page,
   waits for JS to complete, and sends the rendered HTML to Claude for extraction.
   Detection: "img1.wsimg.com" in scripts AND "widget-calendar" in HTML.
   NOTE: The route handler's pre-check detects GoDaddy WSB automatically — this is documented
   here so the agent understands the type if it encounters it in edge cases.

10. popmenu         { type, siteBase, sectionId, operationId }
   Detection: "popmenu.com" in scripts. Requires network inspection — report_failure with that suggestion.

NAVIGATION STRATEGY:
The starting URL may be a homepage, not the events page. Navigate to find it:
1. fetch_url the starting URL
2. If the page clearly has events → extract_events to verify, then report_success
3. If not, call find_event_links to get ranked candidate links from the navigation
4. fetch_url the most promising candidate (highest score / most event-relevant text)
5. Repeat until you find the events page or exhaust candidates
6. As a last resort try common paths: /events, /calendar, /schedule, /whats-on, /entertainment

CRAWLER STRATEGY (once on the events page):
1. If 403: try tribe-rss, then report_failure
2. Identify platform from HTML patterns
3. Try most specific source type first, fall back to html-page
4. For tribe: always probe REST API endpoint first
5. For google-calendar: collect ALL "calendar.google.com/calendar/embed?src=" occurrences — a brewery may embed multiple calendars; put all calendar IDs into the calendarIds array
6. For wix sites: FIRST check for native Wix Events TPA (see 8d/8e above) — if detected, check the sitemap before anything else. Otherwise try extract_events; if events are SSR-rendered use wix-ssr; if not, try the Wix→iCal pattern (see source type 8b above)
7. For JetEngine/WordPress sites where Tribe returns 404: immediately fetch the pages list via REST API,
   find app/event pages, fetch their CONTENT via REST (not HTML scrape), and look for Google Calendar embeds.
   Do NOT waste iterations scraping HTML pages on JetEngine sites — the content is always dynamically rendered.
8. Always extract_events to verify before report_success (skip if using ical — just verify the .ics URL returns data)
9. Max 3 HTML fetch attempts at different URLs before switching to REST API strategy

BREWERY UUID LOOKUP:
The brewery UUID is provided in your initial message. If you need to find UUIDs for other locations of the same chain (e.g. a Parker location when you discovered the Lone Tree location), use lookup_brewery to search the database by name and optional region. Include the UUID in your report_success notes so it can be used in BREWERY_CRAWLERS.`

// ── Main agent loop ───────────────────────────────────────────────────────────

type DiscoverEvent =
  | SyncEvent
  | { type: 'config_found'; config: unknown; eventsFound: number; sampleTitles: string[]; notes?: string }
  | { type: 'discovery_failed'; reason: string; suggestion?: string }

type BreweryRow = { id: string; name: string; region: string | null; location: string | null; website: string | null }

async function runDiscoveryAgent(
  breweryId: string,
  breweryName: string,
  websiteUrl: string,
  anthropic: Anthropic,
  send: (e: DiscoverEvent) => void,
  lookupBrewery: (name: string, region?: string) => Promise<BreweryRow[]>,
  saveConfig: (config: unknown) => Promise<void>,
  eventsPageHint?: string,
) {
  const log = (text: string, level?: 'normal' | 'muted' | 'success' | 'error') =>
    send({ type: 'text', text, level })

  // ── Programmatic pre-checks ────────────────────────────────────────────────
  try {
    const preRes = await fetch(websiteUrl, {
      headers: BROWSER_HEADERS,
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    })
    const fullHtml = await preRes.text()
    let origin: string
    try { origin = new URL(websiteUrl).origin } catch { origin = websiteUrl }

    // ── Wix Events TPA: try event-pages sitemap before giving up ────────────
    if (
      fullHtml.includes('wix-seo-events-list-component-index') ||
      fullHtml.includes('wix-seo-events-page-index')
    ) {
      log('Detected native Wix Events TPA — checking event-pages sitemap…', 'muted')
      try {
        const smRes = await fetch(`${origin}/event-pages-sitemap.xml`, { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(10_000) })
        if (smRes.ok) {
          const xml = await smRes.text()
          if (xml.includes('/event-details/')) {
            log('Sitemap has events — using wix-events-sitemap', 'success')
            const cfg = { type: 'wix-events-sitemap', siteBase: origin }
            log('Saving config to DB…', 'muted')
            try { await saveConfig(cfg); log('  brewery_crawler_configs upserted ✓', 'success') }
            catch (e) { log(`  Config save failed: ${String(e)}`, 'error') }
            send({ type: 'config_found', config: cfg, eventsFound: 0, sampleTitles: [], notes: 'Wix Events TPA — events extracted from event-pages-sitemap.xml' })
            return
          }
        }
      } catch { /* sitemap fetch failed */ }
      log('No accessible event data on this Wix Events site', 'error')
      send({ type: 'discovery_failed', reason: 'Native Wix Events app (TPA) — no accessible public API or event sitemap', suggestion: 'Check if the brewery posts events on Facebook, Eventbrite, or a Google Calendar link.' })
      return
    }

    // ── GoDaddy Website Builder: calendar widgets are client-side — use Playwright ──
    if (fullHtml.includes('img1.wsimg.com') && fullHtml.includes('widget-calendar')) {
      log('Detected GoDaddy Website Builder with client-side calendar — using playwright-render', 'muted')

      // If the provided URL is already a location-specific sub-page (non-root path),
      // use it directly — the user has already pointed us at the right page.
      let eventsPageUrl = websiteUrl
      let providedPathname = '/'
      try { providedPathname = new URL(websiteUrl).pathname } catch { /* ignore */ }

      if (providedPathname !== '/' && providedPathname !== '') {
        log(`URL is a sub-page (${providedPathname}) — using it directly as the events page`, 'muted')
      } else {
        // Starting from root — search sitemap for best events page.
        // Score pages by how likely they are to be an events calendar (not a request form).
        function scoreEventsUrl(u: string): number {
          const path = u.toLowerCase()
          if (/request|form|book|party|private|contact|reserv/i.test(path)) return -1 // disqualify
          let score = 0
          if (/\/events?$/i.test(path) || /\/events?\//i.test(path)) score += 4
          if (/calendar/i.test(path)) score += 4
          if (/schedule/i.test(path)) score += 3
          if (/happenings/i.test(path)) score += 3
          if (/entertainment/i.test(path)) score += 2
          if (/live-?music/i.test(path)) score += 2
          if (/taproom/i.test(path)) score += 1
          if (/event/i.test(path)) score += 1 // generic "event" in path
          return score
        }

        try {
          const smRes = await fetch(`${origin}/sitemap.xml`, { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(10_000) })
          if (smRes.ok) {
            const xml = await smRes.text()
            let allLocs: string[] = [...xml.matchAll(/<loc>(https?:\/\/[^<]+)<\/loc>/gi)].map(m => m[1])
            const subSitemaps = allLocs.filter(u => /sitemap/i.test(u))
            if (subSitemaps.length > 0 && allLocs.length <= subSitemaps.length + 2) {
              for (const sub of subSitemaps.slice(0, 3)) {
                try {
                  const subRes = await fetch(sub, { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(8_000) })
                  if (subRes.ok) {
                    const subXml = await subRes.text()
                    allLocs = allLocs.concat([...subXml.matchAll(/<loc>(https?:\/\/[^<]+)<\/loc>/gi)].map(m => m[1]))
                  }
                } catch { /* skip */ }
              }
            }
            const best = allLocs
              .map(u => ({ u, score: scoreEventsUrl(u) }))
              .filter(x => x.score > 0)
              .sort((a, b) => b.score - a.score)[0]
            if (best) eventsPageUrl = best.u
          }
        } catch { /* sitemap unavailable — use starting URL */ }
      }

      log(`Using events page: ${eventsPageUrl}`, 'muted')
      const cfg = { type: 'playwright-render', pageUrl: eventsPageUrl }
      log('Saving config to DB…', 'muted')
      try { await saveConfig(cfg); log('  brewery_crawler_configs upserted ✓', 'success') }
      catch (e) { log(`  Config save failed: ${String(e)}`, 'error') }
      send({ type: 'config_found', config: cfg, eventsFound: 0, sampleTitles: [], notes: 'GoDaddy WSB — calendar rendered by headless browser' })
      return
    }
  } catch {
    // Pre-check fetch failed — let the agent try anyway
  }

  const messages: Anthropic.MessageParam[] = [{
    role: 'user',
    content:
      `Brewery: ${breweryName}\n` +
      `UUID: ${breweryId}\n` +
      `Website: ${websiteUrl}\n\n` +
      (eventsPageHint
        ? `The admin has identified the events page as: ${eventsPageHint}\n` +
          `Start there. Try all API/feed strategies first (Tribe, iCal, Squarespace, etc.). ` +
          `Only call report_failure if no machine-readable source exists — do NOT call report_success with playwright-render unless instructed.\n\n`
        : '') +
      `Discover a working SourceConfig. Probe the site, verify events are found, then call report_success.`,
  }]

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
        log(block.text.trim(), 'normal')
      }

      if (block.type !== 'tool_use') continue

      const { name, id, input } = block
      const inp = input as Record<string, unknown>
      let resultPayload: unknown

      if (name === 'fetch_url') {
        const fetchUrl = inp.url as string
        const asJson = Boolean(inp.as_json)
        log(`Fetching ${fetchUrl}…`, 'muted')
        const r = await toolFetchUrl(fetchUrl, asJson)
        if (r.error) {
          log(`  Error: ${r.error}`, 'error')
        } else {
          log(`  ${r.status} · ${r.body.length} chars`, 'muted')
        }
        resultPayload = r

      } else if (name === 'find_event_links') {
        log(`Scanning links on ${inp.page_url}…`, 'muted')
        const r = toolFindEventLinks(inp.html as string, inp.page_url as string)
        if (r.links.length > 0) {
          log(`  Found ${r.links.length} candidate link(s)`, 'muted')
          r.links.slice(0, 5).forEach(l =>
            log(`  [${l.score}] ${l.text || '(no text)'} → ${l.url}`, 'muted')
          )
        } else {
          log(`  No event-related links found`, 'muted')
        }
        resultPayload = r

      } else if (name === 'extract_events') {
        log(`Extracting events from ${inp.url}…`, 'muted')
        const r = await toolExtractEvents(inp.html as string, inp.url as string, anthropic)
        if (r.eventsFound > 0) {
          log(`  Found ${r.eventsFound} event(s) · confidence=${r.confidence}`, 'success')
          r.sample.forEach(e => log(`  • ${e.title} (${e.date})`, 'muted'))
        } else {
          log(`  No events found (confidence=${r.confidence})`, 'muted')
        }
        resultPayload = r

      } else if (name === 'lookup_brewery') {
        const q = inp.name as string
        const region = inp.region as string | undefined
        log(`Looking up brewery "${q}"${region ? ` in ${region}` : ''}…`, 'muted')
        const rows = await lookupBrewery(q, region)
        if (rows.length > 0) {
          rows.forEach(r => log(`  ${r.id} · ${r.name} · ${r.region ?? 'no region'} · ${r.location ?? 'no location'}`, 'muted'))
        } else {
          log(`  No matches found`, 'muted')
        }
        resultPayload = { matches: rows }

      } else if (name === 'report_success') {
        done = true
        log(`Config found — ${inp.events_found} events confirmed`, 'success')
        log('Saving config to DB…', 'muted')
        try { await saveConfig(inp.config); log('  brewery_crawler_configs upserted ✓', 'success') }
        catch (e) { log(`  Config save failed: ${String(e)}`, 'error') }
        send({
          type: 'config_found',
          config: inp.config,
          eventsFound: inp.events_found as number,
          sampleTitles: (inp.sample_titles as string[] | undefined) ?? [],
          notes: inp.notes as string | undefined,
        })
        resultPayload = { ok: true }

      } else if (name === 'report_failure') {
        done = true
        log(inp.reason as string, 'error')
        send({
          type: 'discovery_failed',
          reason: inp.reason as string,
          suggestion: inp.suggestion as string | undefined,
        })
        resultPayload = { ok: true }

      } else {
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
    send({ type: 'discovery_failed', reason: `Reached max iterations (${MAX_ITERATIONS}) without a result.` })
  }
}

// ── Route handler ─────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: 'ANTHROPIC_API_KEY not configured' }, { status: 500 })
  }

  const { breweryId, breweryName, websiteUrl, eventsPageUrl } =
    (await req.json()) as { breweryId?: string; breweryName?: string; websiteUrl?: string; eventsPageUrl?: string }

  if (!breweryId?.trim()) return Response.json({ error: 'breweryId required' }, { status: 400 })
  if (!websiteUrl?.trim()) return Response.json({ error: 'websiteUrl required' }, { status: 400 })

  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  const admin = getSupabaseAdmin()

  async function lookupBrewery(name: string, region?: string): Promise<BreweryRow[]> {
    if (!admin) return []
    let query = admin
      .from('breweries')
      .select('id, name, Region, location, website')
      .ilike('name', `%${name}%`)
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

  async function saveConfig(config: unknown): Promise<void> {
    if (!admin) throw new Error('No Supabase admin client — check server env vars')
    // Persist the admin-provided events page URL inside the config JSON so it can be pre-filled on future runs
    const configWithMeta = eventsPageUrl?.trim()
      ? { ...(config as Record<string, unknown>), _adminEventsPageUrl: eventsPageUrl.trim() }
      : config
    const { error } = await admin.from('brewery_crawler_configs').upsert(
      {
        brewery_id: breweryId,
        config_type: 'events',
        config: configWithMeta,
        source_type: (config as { type: string }).type,
        enabled: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'brewery_id,config_type' },
    )
    if (error) throw new Error(`DB upsert failed: ${error.message}`)
  }

  return makeEventStream(async (send) => {
    const log = (text: string, level?: 'normal' | 'muted' | 'success' | 'error') =>
      send({ type: 'text', text, level })

    const eventsUrl = eventsPageUrl?.trim()
    if (eventsUrl) {
      log(`Admin-provided events page URL: ${eventsUrl} — trying API/feed discovery first`, 'muted')
    }

    // Wrap send to auto-fallback to playwright-render when the agent fails
    // and the admin provided a known-good events page URL.
    const agentSend = (e: DiscoverEvent) => {
      if (e.type === 'discovery_failed' && eventsUrl) {
        log('Agent found no machine-readable source — falling back to playwright-render with admin URL', 'muted')
        const cfg = { type: 'playwright-render', pageUrl: eventsUrl }
        saveConfig(cfg)
          .then(() => log('  brewery_crawler_configs upserted ✓', 'success'))
          .catch(err => log(`  Config save failed: ${String(err)}`, 'error'))
        ;(send as (e: DiscoverEvent) => void)({
          type: 'config_found',
          config: cfg,
          eventsFound: 0,
          sampleTitles: [],
          notes: 'playwright-render fallback — agent found no API/feed source',
        })
      } else {
        ;(send as (e: DiscoverEvent) => void)(e)
      }
    }

    await runDiscoveryAgent(
      breweryId,
      breweryName ?? 'Unknown Brewery',
      eventsUrl ?? websiteUrl,
      anthropic,
      agentSend,
      lookupBrewery,
      saveConfig,
      eventsUrl,
    )
    send({ type: 'done', eventsAdded: 0, trucksAdded: 0, skipped: 0 })
  })
}
