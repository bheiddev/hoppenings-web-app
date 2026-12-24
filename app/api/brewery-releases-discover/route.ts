import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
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

    // Always include the page header, then the most beer-rich region.
    const header = full.slice(0, 3_000)
    const beerKeywords = [
      'untappd', 'beermenus', 'taplist', 'tap-list', 'on-tap', 'ontap',
      'beer-menu', 'beermenu', 'draft-list', 'menu', 'abv', 'ibu',
      'squarespace', 'wixsite',
    ]
    let beerStart = -1
    for (const kw of beerKeywords) {
      const idx = full.toLowerCase().indexOf(kw)
      if (idx !== -1) { beerStart = Math.max(0, idx - 2_000); break }
    }
    const body = beerStart > 3_000
      ? header + '\n<!-- ... -->\n' + full.slice(beerStart, beerStart + 12_000)
      : full.slice(0, 15_000)
    return { url, status: res.status, contentType, body }
  } catch (err) {
    return { url, status: -1, contentType: '', body: '', error: String(err) }
  }
}

// ── Tool: find_release_links ──────────────────────────────────────────────────

function toolFindReleaseLinks(html: string, pageUrl: string) {
  let base: URL
  try { base = new URL(pageUrl) } catch { return { links: [] } }

  const linkRe = /<a\s[^>]*?href=(["'])([^"'\s>]+)\1[^>]*>([\s\S]*?)<\/a>/gi
  const BEER_KEYWORDS = [
    'tap', 'taplist', 'menu', 'beer', 'release', 'ontap', 'on-tap',
    'draft', 'cans', 'bottles', 'untappd', 'beermenus', 'beers',
    'what', 'pour', 'seasonal', 'new', 'available',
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
    const score = BEER_KEYWORDS.reduce((s, kw) => s + (haystack.includes(kw) ? 1 : 0), 0)
    if (score > 0 || text.length > 0) {
      links.push({ url: resolved, text, score })
    }
  }

  links.sort((a, b) => b.score - a.score || a.url.localeCompare(b.url))
  return { links: links.slice(0, 15) }
}

// ── Tool: extract_releases ────────────────────────────────────────────────────

async function toolExtractReleases(html: string, url: string, anthropic: Anthropic) {
  const keywords = ['abv', 'ibu', 'taplist', 'beer', 'ale', 'ipa', 'lager', 'stout', 'menu', 'draft']
  let excerpt = html
  for (const kw of keywords) {
    const idx = html.toLowerCase().indexOf(kw)
    if (idx !== -1) {
      const s = Math.max(0, idx - 500)
      excerpt = html.slice(s, s + 20_000)
      break
    }
  }

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1500,
    messages: [{
      role: 'user',
      content:
        `Extract beers currently available or releasing soon from this HTML from ${url}.\n` +
        `Return JSON: {"beers":[{"name":"...","style":"...","abv":"5.2%","description":"..."}],"confidence":"high|medium|low|none"}\n` +
        `Include on-tap beers, new releases, and coming-soon beers. Use "none" if you cannot find real beer listings. No markdown.\n\nHTML:\n${excerpt}`,
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '{}'
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    const parsed = JSON.parse(cleaned) as {
      beers?: Array<{ name: string; style?: string; abv?: string; description?: string }>
      confidence?: string
    }
    const beers = Array.isArray(parsed.beers) ? parsed.beers : []
    const confidence = (['high', 'medium', 'low', 'none'] as const).includes(parsed.confidence as never)
      ? (parsed.confidence as 'high' | 'medium' | 'low' | 'none')
      : beers.length > 0 ? 'medium' : 'none'
    return { beersFound: beers.length, sample: beers.slice(0, 5), confidence }
  } catch {
    return { beersFound: 0, sample: [], confidence: 'none' as const }
  }
}

// ── Tool definitions ──────────────────────────────────────────────────────────

const TOOLS: Anthropic.Tool[] = [
  {
    name: 'fetch_url',
    description:
      'Fetch any URL with browser-like headers. Returns HTTP status, content-type, and up to 15 KB of body ' +
      '(focused on beer-rich regions in HTML). Use to load taplist/menu pages and probe API endpoints.',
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
    name: 'find_release_links',
    description:
      'Scan HTML for links that might lead to a taplist, beer menu, or releases page. ' +
      'Returns up to 15 candidate URLs ranked by beer-relevance. ' +
      'Use this when the starting URL is a homepage — navigate to the right page first.',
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
    name: 'extract_releases',
    description:
      'Use Claude Haiku to extract beer listings from HTML. Returns count, sample, and confidence. ' +
      'Always call this to verify beers are present before reporting success.',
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
    name: 'lookup_brewery',
    description:
      'Search the Hoppenings database for breweries by name and optional region. ' +
      'Returns matching brewery rows with id, name, region, location, and website. ' +
      'Use this to find the UUID of a brewery or discover other locations of the same chain.',
    input_schema: {
      type: 'object' as const,
      properties: {
        name: { type: 'string', description: 'Brewery name or partial name to search for (case-insensitive)' },
        region: { type: 'string', description: 'Optional region to narrow results' },
      },
      required: ['name'],
    },
  },
  {
    name: 'report_success',
    description:
      'Report a confirmed working ReleaseSourceConfig. Only call after extract_releases returned confidence=high or medium.',
    input_schema: {
      type: 'object' as const,
      properties: {
        config: { type: 'object' as const, description: 'Complete ReleaseSourceConfig object' },
        beers_found: { type: 'number' },
        sample_beers: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              style: { type: 'string' },
              abv: { type: 'string' },
            },
          },
        },
        notes: { type: 'string' },
      },
      required: ['config', 'beers_found'],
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

const SYSTEM = `You are a beer release discovery agent for Hoppenings, a brewery events platform.
Find a working ReleaseSourceConfig for a brewery website that enables automated beer list extraction.
The goal is to find the page or API endpoint that lists beers currently on tap, new releases, or upcoming releases.

AVAILABLE SOURCE TYPES:
1. html-taplist { type, pageUrl }
   A plain HTML page listing beers (name, style, ABV). Common paths: /ontap, /beers, /menu, /taplist, /on-tap, /draft-list.
   Test: fetch + extract_releases confirms beers are present.

2. untappd { type, venueId }
   Many breweries embed their Untappd menu. Detection: "business.untappd.com" or "untappd" in scripts/iframes.
   The venue ID is a number. Test: GET https://business.untappd.com/api/v1/menus/{venueId}?full=true (as_json: true).
   Also check for Untappd widget embed code like: <div class="untappd-menu" data-venue-id="12345">

3. squarespace-menu { type, siteBase, collectionId, crumbPage }
   Squarespace sites that list beers as a collection (not events). Detection: "squarespace.com" in scripts.
   The collectionId is a hex string near "collectionId" in the page source. Use crumbPage to get the crumb token.

4. beermenus { type, venueSlug }
   Detection: "beermenus.com" in page source or scripts.
   The slug appears in beermenus.com/places/{slug}. Test: fetch the BeerMenus API or embed URL.

5. craftpeak { type, pageUrl }
   Detection: "craftpeak" or "cms.craftpeak.com" in scripts. The taplist is SSR-rendered or via their API.
   Test with extract_releases on the page.

6. wix-menu { type, pageUrl }
   Wix sites that SSR-render their beer list on a /beers or /menu page.
   Test with extract_releases first — if beers are present in the HTML, use wix-menu.

NAVIGATION STRATEGY:
1. fetch_url the starting URL
2. If the page clearly has a beer list → extract_releases to verify, then report_success
3. If not, call find_release_links to get ranked candidate links
4. fetch_url the most promising candidate
5. Repeat until you find a beer list page or exhaust candidates
6. As a last resort try common paths: /ontap, /beers, /menu, /taplist, /on-tap, /draft-list, /our-beers

DISCOVERY STRATEGY (once on a potential beer page):
1. Run extract_releases — if confidence=high or medium, report_success immediately
2. Check for Untappd embeds (look for "untappd" in scripts, iframe src, or div data attributes)
3. Check for Squarespace, BeerMenus, Craftpeak patterns
4. If the page returns 403 or is JS-heavy with no SSR content, try the Untappd API as a fallback
5. Max 3 fetch attempts at different URLs before concluding inaccessible
6. Always extract_releases to verify before report_success

BREWERY UUID LOOKUP:
The brewery UUID is provided in your initial message. Use lookup_brewery to find UUIDs for other locations of the same chain if needed.`

// ── Main agent loop ───────────────────────────────────────────────────────────

export type ReleaseDiscoverEvent =
  | SyncEvent
  | {
      type: 'config_found'
      config: unknown
      beersFound: number
      sampleBeers: Array<{ name: string; style?: string; abv?: string }>
      notes?: string
    }
  | { type: 'discovery_failed'; reason: string; suggestion?: string }

type BreweryRow = { id: string; name: string; region: string | null; location: string | null; website: string | null }

async function runReleasesDiscoveryAgent(
  breweryId: string,
  breweryName: string,
  websiteUrl: string,
  anthropic: Anthropic,
  send: (e: ReleaseDiscoverEvent) => void,
  lookupBrewery: (name: string, region?: string) => Promise<BreweryRow[]>,
) {
  const log = (text: string, level?: 'normal' | 'muted' | 'success' | 'error') =>
    send({ type: 'text', text, level })

  const messages: Anthropic.MessageParam[] = [{
    role: 'user',
    content:
      `Brewery: ${breweryName}\n` +
      `UUID: ${breweryId}\n` +
      `Website: ${websiteUrl}\n\n` +
      `Discover a working ReleaseSourceConfig. Find the taplist or beer menu, verify beers are found, then call report_success.`,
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

      } else if (name === 'find_release_links') {
        log(`Scanning links on ${inp.page_url}…`, 'muted')
        const r = toolFindReleaseLinks(inp.html as string, inp.page_url as string)
        if (r.links.length > 0) {
          log(`  Found ${r.links.length} candidate link(s)`, 'muted')
          r.links.slice(0, 5).forEach(l =>
            log(`  [${l.score}] ${l.text || '(no text)'} → ${l.url}`, 'muted')
          )
        } else {
          log(`  No beer-related links found`, 'muted')
        }
        resultPayload = r

      } else if (name === 'extract_releases') {
        log(`Extracting beers from ${inp.url}…`, 'muted')
        const r = await toolExtractReleases(inp.html as string, inp.url as string, anthropic)
        if (r.beersFound > 0) {
          log(`  Found ${r.beersFound} beer(s) · confidence=${r.confidence}`, 'success')
          r.sample.forEach(b => log(`  • ${b.name}${b.style ? ` — ${b.style}` : ''}${b.abv ? ` (${b.abv})` : ''}`, 'muted'))
        } else {
          log(`  No beers found (confidence=${r.confidence})`, 'muted')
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
        log(`Config found — ${inp.beers_found} beers confirmed`, 'success')
        send({
          type: 'config_found',
          config: inp.config,
          beersFound: inp.beers_found as number,
          sampleBeers: (inp.sample_beers as Array<{ name: string; style?: string; abv?: string }> | undefined) ?? [],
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

  const { breweryId, breweryName, websiteUrl } =
    (await req.json()) as { breweryId?: string; breweryName?: string; websiteUrl?: string }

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

  return makeEventStream(async (send) => {
    await runReleasesDiscoveryAgent(
      breweryId,
      breweryName ?? 'Unknown Brewery',
      websiteUrl,
      anthropic,
      send as (e: ReleaseDiscoverEvent) => void,
      lookupBrewery,
    )
    send({ type: 'done', eventsAdded: 0, trucksAdded: 0, skipped: 0 })
  })
}
