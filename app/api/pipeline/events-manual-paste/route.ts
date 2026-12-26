import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import {
  verifyAdmin,
  getServiceClient,
  makeEventStream,
  loadExistingEvents,
  loadExistingTrucks,
  insertEvents,
  insertTrucks,
  revalidateAdmin,
} from '@/lib/crawlerUtils'
import type { ParsedEvent, ParsedTruck } from '@/lib/crawlerTypes'

export const maxDuration = 60

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: 'ANTHROPIC_API_KEY not configured' }, { status: 500 })
  }

  const { breweryId, text } = (await req.json()) as { breweryId?: string; text?: string }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })
  if (!text?.trim()) return Response.json({ error: 'text is required' }, { status: 400 })

  const supabase = getServiceClient()
  if (!supabase) return Response.json({ error: 'Missing server env vars' }, { status: 500 })

  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  const today = new Date().toISOString().slice(0, 10)

  return makeEventStream(async (send) => {
    const log = (msg: string, level?: 'normal' | 'muted' | 'success' | 'error') =>
      send({ type: 'text', text: msg, level })

    // ── Parse pasted text with Claude ──────────────────────────────────────────
    log('Parsing pasted text with Claude…', 'muted')

    const prompt =
      `Today's date is ${today}. The following text was copy-pasted from a brewery's event calendar.\n` +
      `Extract every upcoming event (on or after today) and return a JSON array.\n\n` +
      `For each event return:\n` +
      `  title: string — exact event title as shown, no paraphrasing or changes\n` +
      `  date: "YYYY-MM-DD" — full date (use today's year unless a different year is clearly shown)\n` +
      `  start_time: "HH:MM:SS" or null — convert to 24-hour format\n` +
      `  end_time: "HH:MM:SS" or null — if an end time is shown, include it\n` +
      `  cost: number — the lowest listed admission price in dollars (e.g. if "$60 / $40 for students" use 40); 0 only if explicitly free or no price is mentioned at all\n` +
      `  description: string or null — copy the original event description text as-is, preserving all details. If a registration URL or ticket link appears anywhere in the text, append it on a new line at the end of the description.\n` +
      `  kind: "truck" if this is a food truck visit, otherwise "event"\n\n` +
      `If a food truck name is listed, set kind="truck" and use the truck name as the title.\n` +
      `De-duplicate: if the same event appears multiple times, include it only once.\n` +
      `Return a raw JSON array only — no markdown, no explanation. If nothing found, return [].\n\n` +
      `TEXT:\n${text.slice(0, 20_000)}`

    const response = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 4000,
      messages: [{ role: 'user', content: prompt }],
    })

    const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '[]'
    log(`  Raw response: ${raw.slice(0, 300)}${raw.length > 300 ? '…' : ''}`, 'muted')
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()

    let parsed: Array<{ title?: string; date?: string; start_time?: string | null; end_time?: string | null; cost?: number; description?: string | null; kind?: string }>
    try {
      const p = JSON.parse(cleaned)
      parsed = Array.isArray(p) ? p : []
    } catch {
      log(`Parse failed: ${raw.slice(0, 200)}`, 'error')
      send({ type: 'done', eventsAdded: 0, trucksAdded: 0, skipped: 0 })
      return
    }

    const upcoming = parsed.filter(e => typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.date >= today)
    log(`  Parsed ${parsed.length} item(s) → ${upcoming.length} upcoming`, 'muted')

    const events: ParsedEvent[] = upcoming
      .filter(e => e.kind !== 'truck')
      .map(e => ({
        title: e.title ?? '',
        date: e.date ?? '',
        start_time: e.start_time ?? null,
        end_time: null,
        cost: e.cost ?? 0,
        description: e.description ?? null,
      }))

    const trucks: ParsedTruck[] = upcoming
      .filter(e => e.kind === 'truck')
      .map(e => ({ name: e.title ?? '', date: e.date ?? '' }))

    log(`  ${events.length} event(s), ${trucks.length} food truck(s) to process`, 'muted')

    // ── Dedup + insert ──────────────────────────────────────────────────────────
    log('Loading existing events for dedup…', 'muted')
    const existingEvents = await loadExistingEvents(supabase, breweryId)
    const existingTrucks = await loadExistingTrucks(supabase, breweryId)
    log(`  ${existingEvents.size} existing event(s), ${existingTrucks.size} existing truck(s)`, 'muted')

    const { added: eventsAdded, skipped: eventsSkipped } =
      await insertEvents(supabase, breweryId, events, existingEvents, send)

    const { added: trucksAdded, skipped: trucksSkipped } =
      await insertTrucks(supabase, breweryId, trucks, existingTrucks, send)

    revalidateAdmin()

    const totalSkipped = eventsSkipped + trucksSkipped
    log(
      `✓ Done — ${eventsAdded} event(s) added, ${trucksAdded} truck(s) added, ${totalSkipped} duplicate(s) skipped`,
      eventsAdded + trucksAdded > 0 ? 'success' : 'muted',
    )
    send({ type: 'done', eventsAdded, trucksAdded, skipped: totalSkipped })
  })
}
