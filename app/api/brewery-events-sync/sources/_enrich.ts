/** Shared Claude Haiku enrichment for iCal-style event entries. */

import Anthropic from '@anthropic-ai/sdk'
import type { ParsedEvent } from '@/lib/crawlerTypes'

export type Category = 'food_truck' | 'event' | 'skip'
export type EnrichedEntry = { category: Category; title: string; description: string | null }

/** Use Claude Haiku to enrich unique event names with category, display title, and description. */
export async function enrichEvents(names: string[], anthropic: Anthropic): Promise<Map<string, EnrichedEntry>> {
  if (names.length === 0) return new Map()

  const numbered = names.map((n, i) => `${i + 1}. ${n || '(empty)'}`).join('\n')
  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 4000,
    messages: [{
      role: 'user',
      content:
        `These are event calendar entries from a brewery that hosts food trucks, live music acts, and special events.\n\n` +
        `For each entry:\n` +
        `1. category — one of: food_truck, event, or skip\n` +
        `   - food_truck: a food truck or food vendor (BBQ, pizza, catering, etc.)\n` +
        `   - event: live music, trivia, bingo, happy hour, themed night, or any hosted activity\n` +
        `   - skip: holidays, closures, internal notes, or anything not a real customer-facing event\n` +
        `2. title — a clean display title following these rules:\n` +
        `   - If the entry is a musician, solo artist, or band name (e.g. "Neil Grover", "Cubbage - Full Band", "Ricky Bobby Duo"), format as: "Live Music: [name]"\n` +
        `   - If the entry is blank or "(empty)", use: "Live Music"\n` +
        `   - For food trucks, trivia nights, and other non-music events, use the entry name as-is (cleaned up)\n` +
        `3. description — 1–2 sentences for a brewery event listing.\n` +
        `   - For live music: mention the artist/band name and keep it inviting\n` +
        `   - For food trucks: describe the cuisine style\n` +
        `   - For other events: describe what attendees can expect\n` +
        `   - Null for skip\n\n` +
        `Return ONLY a JSON object keyed by entry number, e.g.:\n` +
        `{"1":{"category":"event","title":"Live Music: Neil Grover","description":"Join us for a live performance by Neil Grover."}}\n\n` +
        `Entries:\n${numbered}`,
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '{}'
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
        `For each, write 1–2 sentences that are enthusiastic and welcoming — mention the event name and ` +
        `when it's happening. If it looks like a food truck, describe the vibe of the cuisine. ` +
        `If it's live music, hype it up. Keep it concise and fun.\n` +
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
