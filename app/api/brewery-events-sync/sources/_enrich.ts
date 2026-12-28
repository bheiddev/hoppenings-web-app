/** Shared Claude Haiku enrichment for iCal-style event entries. */

import Anthropic from '@anthropic-ai/sdk'
import type { ParsedEvent } from '@/lib/crawlerTypes'

export type Category = 'food_truck' | 'event' | 'skip'
export type EnrichedEntry = { category: Category; title: string; description: string | null }

/** Use Claude Haiku to enrich unique event names with category, display title, and description. */
export async function enrichEvents(
  names: string[],
  anthropic: Anthropic,
  log?: (msg: string) => void,
): Promise<Map<string, EnrichedEntry>> {
  if (names.length === 0) return new Map()

  const numbered = names.map((n, i) => `${i + 1}. ${n || '(empty)'}`).join('\n')

  log?.('  Enrichment rules being sent to Claude Haiku:')
  log?.('    Categories: food_truck (vendor) → event (live music or named activity) → skip (closures/specials/ambiguous)')
  log?.('    Title rules: live music → "Live Music: [name]", activities → cleaned name, food_truck → vendor name, skip → null')

  const enrichPrompt =
    `These are calendar entries from a brewery. Categorize each one.\n\n` +
    `CATEGORY RULES — apply strictly in this order:\n\n` +
    `1. food_truck — the entry is clearly a food vendor, food truck, pop-up kitchen, or catering company.\n` +
    `   Strong signals: words like Kitchen, BBQ, Grill, Eats, Bites, Burger, Taco, Pizza, Wings, Smokehouse,\n` +
    `   Food Truck, Catering, Cuisine, Chef, Restaurant, Market, Deli, Noodle, Ramen, Fusion, Latin, Soul Food.\n\n` +
    `2. event — ONLY if the entry is UNAMBIGUOUSLY a live performance or hosted activity:\n` +
    `   - Live music: a musician name, band name, or DJ (e.g. "Neil Grover", "Ricky Bobby Duo", "DJ Spinz")\n` +
    `   - Named activity: Trivia Night, Bingo, Yoga, Run Club, Comedy Night, Open Mic\n` +
    `   IMPORTANT: Do NOT classify as event if the entry could plausibly be a food vendor.\n` +
    `   When in doubt between food_truck and event, choose food_truck.\n\n` +
    `3. skip — use this for ANYTHING that doesn't clearly fit food_truck or event:\n` +
    `   - Holidays, brewery closures, specials, tap releases, store hours\n` +
    `   - Ambiguous entries (e.g. a name that could be a food truck OR a band)\n` +
    `   - Entries with no meaningful content\n\n` +
    `TITLE RULES:\n` +
    `   - event (live music): format as "Live Music: [name]". If blank, use "Live Music".\n` +
    `   - event (activity): use the entry name cleaned up (e.g. "Trivia Night")\n` +
    `   - food_truck: use the vendor name cleaned up\n` +
    `   - skip: null\n\n` +
    `DESCRIPTION RULES:\n` +
    `   - event: 1–3 inviting sentences. For music, mention the artist; for activities, describe what to expect.\n` +
    `     If the description includes a URL or link, place it on its own paragraph separated by a blank line.\n` +
    `   - food_truck: 1 sentence describing the cuisine style\n` +
    `   - skip: null\n\n` +
    `Return ONLY a JSON object keyed by entry number, e.g.:\n` +
    `{"1":{"category":"event","title":"Live Music: Neil Grover","description":"Catch a live set..."}}\n\n` +
    `Entries:\n${numbered}`

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 4000,
    messages: [{ role: 'user', content: enrichPrompt }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '{}'
  log?.(`  Claude raw categorisation: ${raw.slice(0, 600)}${raw.length > 600 ? '…' : ''}`)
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

// ---------------------------------------------------------------------------
// Fallback description generator
// ---------------------------------------------------------------------------

function fmt12h(time: string): string {
  const [hhStr, mmStr] = time.split(':')
  const hh = parseInt(hhStr, 10)
  const mm = mmStr ?? '00'
  const period = hh < 12 ? 'AM' : 'PM'
  const h12 = hh % 12 === 0 ? 12 : hh % 12
  return mm === '00' ? `${h12} ${period}` : `${h12}:${mm} ${period}`
}

function fmtDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const months = ['January','February','March','April','May','June',
                  'July','August','September','October','November','December']
  return `${months[(m ?? 1) - 1]} ${d}, ${y}`
}

/**
 * Post-enrichment pass: generates excited, user-friendly descriptions for any
 * events that still have a null description. Batches all nulls into a single
 * Claude Haiku call to keep latency low.
 */
export async function fillMissingDescriptions(
  events: ParsedEvent[],
  anthropic: Anthropic,
  log: (msg: string) => void,
): Promise<ParsedEvent[]> {
  const nullIdxs = events.reduce<number[]>((acc, e, i) => {
    if (!e.description?.trim()) acc.push(i)
    return acc
  }, [])

  if (nullIdxs.length === 0) return events

  log(`Generating descriptions for ${nullIdxs.length} event(s) with no description…`)

  const lines = nullIdxs.map((i, pos) => {
    const e = events[i]
    const datePart = fmtDate(e.date)
    const timePart = e.start_time ? ` at ${fmt12h(e.start_time)}` : ''
    return `${pos + 1}. "${e.title}" — ${datePart}${timePart}`
  })

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 2000,
    messages: [{
      role: 'user',
      content:
        `These are upcoming brewery events that need short descriptions for a brewery listing app.\n` +
        `For each, write 1–3 sentences that are enthusiastic and welcoming — mention the event name and ` +
        `when it's happening. If it looks like a food truck, describe the vibe of the cuisine. ` +
        `If it's live music, hype it up. Keep it concise and fun.\n` +
        `Formatting: use \\n\\n (a blank line) to separate paragraphs. ` +
        `If you include any URL or link, place it alone on its own paragraph.\n` +
        `Return ONLY a JSON object keyed by number, e.g.: {"1":"Come enjoy live music...","2":"..."}\n\n` +
        `Events:\n${lines.join('\n')}`,
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '{}'
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()

  const result = [...events]
  try {
    const parsed = JSON.parse(cleaned) as Record<string, string>
    nullIdxs.forEach((eventIdx, pos) => {
      const desc = parsed[String(pos + 1)]
      if (desc?.trim()) {
        result[eventIdx] = { ...result[eventIdx], description: desc.trim() }
      }
    })
  } catch {
    // best-effort — leave nulls if Claude response can't be parsed
  }

  return result
}

// ---------------------------------------------------------------------------
// Business rules post-processing
// ---------------------------------------------------------------------------

const CHARITY_RE = /\bcharit(y|ies|able)\b/i
const DOLLAR_OFF_RE = /\$\s*\d+(\.\d{2})?\s*off\b/i

/**
 * Ensure URLs in a description sit on their own paragraph.
 * Wraps any bare http(s) URL that isn't already on its own line with \n\n on each side.
 */
function paragraphifyUrls(text: string): string {
  // Split on URLs, then reassemble with blank-line wrapping
  const URL_RE = /(https?:\/\/[^\s\],)]+)/g
  return text
    .replace(URL_RE, (url) => `\n\n${url}\n\n`)
    // Collapse more than two consecutive newlines back to two
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Apply domain-specific business rules to a list of parsed events:
 *
 * 1. Charity + "$X off" → cost = 0
 *    If an event's description mentions charity and a dollar-off discount,
 *    treat the event as free (the discount makes it complimentary).
 *
 * 2. Paragraph breaks around URLs
 *    Any bare URL in a description gets its own paragraph so it renders cleanly.
 */
export function applyBusinessRules(events: ParsedEvent[]): ParsedEvent[] {
  return events.map(e => {
    let { cost, description } = e

    if (description) {
      // Rule 1: charity + "$X off" → free
      if (CHARITY_RE.test(description) && DOLLAR_OFF_RE.test(description)) {
        cost = 0
      }

      // Rule 2: paragraph breaks around URLs
      description = paragraphifyUrls(description)
    }

    return cost !== e.cost || description !== e.description
      ? { ...e, cost, description }
      : e
  })
}
