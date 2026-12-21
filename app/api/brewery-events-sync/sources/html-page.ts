import Anthropic from '@anthropic-ai/sdk'
import type { SourceConfig, SourceResult, LogFn } from '@/lib/crawlerTypes'

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

/** Find the best content window to send to Claude — stop at any "past events" section. */
function sliceUpcoming(html: string): string {
  // Drop everything after a "past performances / past events" heading
  const pastMarkerRe = /past\s+(performances?|events?|shows?)/i
  const pastIdx = html.search(pastMarkerRe)
  const truncated = pastIdx !== -1 ? html.slice(0, pastIdx) : html

  // Strip <style> and <script> blocks
  const stripped = truncated
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')

  // Keep up to 40k chars — enough for several months of events
  return stripped.length > 40_000 ? stripped.slice(0, 40_000) : stripped
}

export async function fetchHtmlPage(
  config: Extract<SourceConfig, { type: 'html-page' }>,
  today: string,
  log: LogFn,
  anthropic: Anthropic,
): Promise<SourceResult> {
  const { pageUrl } = config

  log(`Fetching ${pageUrl}…`)
  const res = await fetch(pageUrl, { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching page`)
  const html = await res.text()
  log(`  got ${html.length.toLocaleString()} chars`, 'muted')

  const snippet = sliceUpcoming(html)
  log(`  sending ${snippet.length.toLocaleString()} chars to Claude…`, 'muted')

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 4000,
    messages: [{
      role: 'user',
      content:
        `The following is HTML from a brewery's live music / events schedule page: ${pageUrl}\n` +
        `Today's date is ${today}. Extract all upcoming events on or after today.\n\n` +
        `The page may group events under month headings (e.g. "DECEMBER 2026"). Use those headings to determine the year for each event's date.\n\n` +
        `For each event return a JSON object:\n` +
        `  title: string — performer name or event title. Prefix musician/band names with "Live Music: " (e.g. "Live Music: Shark 2.0"). Leave themed nights, trivia, etc. as-is.\n` +
        `  date: "YYYY-MM-DD" — full date\n` +
        `  start_time: "HH:MM:SS" or null — convert to 24-hour format\n` +
        `  end_time: null\n` +
        `  cost: 0\n` +
        `  description: null\n\n` +
        `Return a raw JSON array only — no markdown, no explanation. If no upcoming events, return [].\n\n` +
        `HTML:\n${snippet}`,
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '[]'
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()

  let events = []
  try {
    const parsed = JSON.parse(cleaned)
    events = Array.isArray(parsed) ? parsed : []
  } catch {
    log(`  Claude parse failed: ${raw.slice(0, 200)}`, 'error')
    return { events: [], trucks: [] }
  }

  // Filter to genuinely upcoming and validate date format
  const upcoming = events.filter((e: { date?: string }) =>
    typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.date >= today
  )

  log(`  found ${upcoming.length} upcoming event(s)`, upcoming.length > 0 ? 'success' : 'muted')
  return { events: upcoming, trucks: [] }
}
