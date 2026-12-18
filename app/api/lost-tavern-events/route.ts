import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { revalidatePath } from 'next/cache'

export const maxDuration = 120

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

async function verifyAdmin(token: string): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return false
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return false
  const admin = getSupabaseAdmin()
  if (!admin) return false
  const { data: profile } = await admin.from('profiles').select('admin').eq('id', user.id).single()
  return Boolean(profile?.admin)
}

export type LostTavernEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'event_added'; title: string; date: string }
  | { type: 'event_skipped'; title: string; date: string; reason: string }
  | { type: 'truck_added'; name: string; date: string }
  | { type: 'truck_skipped'; name: string; date: string; reason: string }
  | { type: 'done'; eventsAdded: number; trucksAdded: number; skipped: number }
  | { type: 'error'; message: string }

type RawVEvent = { summary: string; dtstart: string; dtend: string }

/** Parse VEVENT blocks out of an iCal string. */
function parseIcal(ics: string): RawVEvent[] {
  const events: RawVEvent[] = []
  const blocks = ics.split('BEGIN:VEVENT')
  for (const block of blocks.slice(1)) {
    const get = (key: string) => {
      // Handle folded lines (lines starting with space are continuations)
      const unfolded = block.replace(/\r?\n[ \t]/g, '')
      const m = unfolded.match(new RegExp(`${key}(?:;[^:]*)?:([^\r\n]+)`))
      return m ? m[1].trim() : ''
    }
    const summary = get('SUMMARY')
    const dtstart = get('DTSTART')
    const dtend = get('DTEND')
    if (dtstart) events.push({ summary, dtstart, dtend })
  }
  return events
}

/**
 * Convert iCal datetime to YYYY-MM-DD and HH:MM:SS in Eastern Time.
 * Handles both UTC (Z suffix) and floating/local formats.
 */
function parseDt(raw: string): { date: string; time: string } | null {
  // All-day: YYYYMMDD
  const allDay = raw.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (allDay) return { date: `${allDay[1]}-${allDay[2]}-${allDay[3]}`, time: '00:00:00' }

  // DateTime: YYYYMMDDTHHMMSS[Z]
  const dt = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/)
  if (!dt) return null

  const isUtc = dt[7] === 'Z'
  const isoStr = `${dt[1]}-${dt[2]}-${dt[3]}T${dt[4]}:${dt[5]}:${dt[6]}${isUtc ? 'Z' : ''}`
  const d = new Date(isoStr)
  if (isNaN(d.getTime())) return null

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '00'
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}:${get('second')}`,
  }
}

type Category = 'food_truck' | 'event' | 'skip'
type EnrichedEntry = { category: Category; title: string; description: string | null }

/** Use Claude Haiku to enrich unique event names with category, display title, and description. */
async function enrichEvents(
  names: string[],
  anthropic: Anthropic,
): Promise<Map<string, EnrichedEntry>> {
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
        `   - For live music: mention the artist/band name and keep it inviting (e.g. "Join us for a live performance by Neil Grover.")\n` +
        `   - For food trucks: describe the cuisine style\n` +
        `   - For other events: describe what attendees can expect\n` +
        `   - Null for skip\n\n` +
        `Return ONLY a JSON object keyed by entry number, e.g.:\n` +
        `{"1":{"category":"event","title":"Live Music: Neil Grover","description":"Join us for a live performance by Neil Grover."},"2":{"category":"food_truck","title":"Old Pappy's BBQ","description":"Smoky slow-cooked BBQ classics."}}\n\n` +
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

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { breweryId, pageUrl, calendarIndex } = (await req.json()) as {
    breweryId?: string
    pageUrl?: string
    calendarIndex?: number
  }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })
  if (!pageUrl?.trim()) return Response.json({ error: 'pageUrl is required' }, { status: 400 })
  if (calendarIndex == null) return Response.json({ error: 'calendarIndex is required' }, { status: 400 })

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.service_role ?? process.env.SERVICE_ROLE
  if (!process.env.ANTHROPIC_API_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL || !serviceKey) {
    return Response.json({ error: 'Missing server env vars' }, { status: 500 })
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      function send(event: LostTavernEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })
        const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey!)
        const today = new Date().toISOString().slice(0, 10)

        // 1. Discover iCal URL from the unified calendar page
        send({ type: 'text', text: `Fetching calendar page…`, level: 'normal' })
        const pageRes = await fetch(pageUrl, { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
        if (!pageRes.ok) { send({ type: 'error', message: `HTTP ${pageRes.status} fetching page` }); return }
        const pageHtml = await pageRes.text()

        // The Wix site renders iframes via JS. The wrapper URLs live in a Wix features JSON
        // that is prefetched by the page. Find that prefetch link (not masterPage) and fetch it.
        const featuresMatch = pageHtml.match(
          /href="(https:\/\/siteassets\.parastorage\.com[^"]+module=thunderbolt-features[^"]+)"\s[^>]*id="features_(?!masterPage)[^"]+"/
        )
        if (!featuresMatch) {
          send({ type: 'error', message: 'Could not find Wix features prefetch URL in page' }); return
        }
        send({ type: 'text', text: `  fetching Wix page features JSON…`, level: 'muted' })
        const featuresRes = await fetch(featuresMatch[1], { headers: HEADERS, signal: AbortSignal.timeout(15_000) })
        if (!featuresRes.ok) { send({ type: 'error', message: `HTTP ${featuresRes.status} fetching features` }); return }
        const featuresText = await featuresRes.text()

        // Extract filesusr wrapper URLs from the features JSON in document order
        const wrapperMatches = [...featuresText.matchAll(/https:\/\/[^"'\s]*filesusr\.com\/html\/[^"'\s]+/g)]
        const wrapperUrl = wrapperMatches[calendarIndex]?.[0]
        if (!wrapperUrl) {
          send({ type: 'error', message: `Could not find calendar iframe #${calendarIndex} in features JSON` }); return
        }
        send({ type: 'text', text: `  found wrapper iframe #${calendarIndex}`, level: 'muted' })

        // Fetch the wrapper HTML to extract the Google Calendar embed src
        const wrapperRes = await fetch(wrapperUrl, { headers: HEADERS, signal: AbortSignal.timeout(10_000) })
        if (!wrapperRes.ok) { send({ type: 'error', message: `HTTP ${wrapperRes.status} fetching wrapper` }); return }
        const wrapperHtml = await wrapperRes.text()

        // Extract calendar ID from embed URL: src="https://calendar.google.com/calendar/embed?src=CALENDAR_ID&..."
        const embedMatch = wrapperHtml.match(/calendar\.google\.com\/calendar\/embed\?src=([^&"']+)/)
        if (!embedMatch) { send({ type: 'error', message: 'Could not find Google Calendar embed src in wrapper' }); return }
        const calendarId = decodeURIComponent(embedMatch[1])
        const icalUrl = `https://calendar.google.com/calendar/ical/${encodeURIComponent(calendarId)}/public/basic.ics`
        send({ type: 'text', text: `  calendar: ${calendarId}`, level: 'muted' })

        // 2. Fetch iCal feed
        send({ type: 'text', text: `Fetching iCal feed…`, level: 'normal' })
        const res = await fetch(icalUrl, { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
        if (!res.ok) { send({ type: 'error', message: `HTTP ${res.status} fetching iCal` }); return }
        const ics = await res.text()
        send({ type: 'text', text: `  got ${ics.length.toLocaleString()} chars`, level: 'muted' })

        // 2. Parse and filter to upcoming events
        const raw = parseIcal(ics)
        const upcoming = raw
          .map(e => ({ ...e, parsed: parseDt(e.dtstart), parsedEnd: parseDt(e.dtend) }))
          .filter(e => e.parsed && e.parsed.date >= today)
        send({ type: 'text', text: `  ${raw.length} total events, ${upcoming.length} upcoming`, level: 'muted' })

        if (upcoming.length === 0) {
          send({ type: 'done', eventsAdded: 0, trucksAdded: 0, skipped: 0 })
          return
        }

        // 3. Enrich unique summaries with Claude (category + title + description)
        const uniqueNames = [...new Set(upcoming.map(e => e.summary))]
        send({ type: 'text', text: `Enriching ${uniqueNames.length} unique event name(s) with Claude…`, level: 'normal' })
        const enriched = await enrichEvents(uniqueNames, anthropic)
        const counts = { food_truck: 0, event: 0, skip: 0 }
        for (const e of enriched.values()) counts[e.category]++
        send({ type: 'text', text: `  ${counts.event} event(s), ${counts.food_truck} food truck(s), ${counts.skip} skipped`, level: 'muted' })

        // 4. Load existing data for dedup
        const [{ data: existingEvents }, { data: existingTrucks }] = await Promise.all([
          supabase.from('events_base').select('title, event_date').eq('brewery_id', breweryId),
          supabase.from('food_trucks').select('name, date').eq('brewery_id', breweryId),
        ])
        const eventSet = new Set((existingEvents ?? []).map(e => `${(e.title as string).toLowerCase()}|${e.event_date as string}`))
        const truckSet = new Set((existingTrucks ?? []).map(r => `${(r.name as string).toLowerCase()}|${r.date as string}`))

        // 5. Insert
        let eventsAdded = 0, trucksAdded = 0, skipped = 0

        for (const e of upcoming) {
          if (!e.parsed) continue
          const entry = enriched.get(e.summary) ?? { category: 'skip' as Category, title: e.summary || 'Live Music', description: null }
          const { category: cat, title, description } = entry
          const { date, time: start_time } = e.parsed
          const end_time = e.parsedEnd?.time ?? null

          if (cat === 'skip') { skipped++; continue }

          if (cat === 'food_truck') {
            const key = `${title.toLowerCase()}|${date}`
            if (truckSet.has(key)) {
              send({ type: 'truck_skipped', name: title, date, reason: 'already exists' })
              skipped++; continue
            }
            const { error } = await supabase.from('food_trucks').insert({
              brewery_id: breweryId, name: title, date, permanent: false,
            })
            if (error) {
              send({ type: 'truck_skipped', name: title, date, reason: error.message })
              skipped++
            } else {
              send({ type: 'truck_added', name: title, date })
              trucksAdded++; truckSet.add(key)
            }
            continue
          }

          // event
          const key = `${title.toLowerCase()}|${date}`
          if (eventSet.has(key)) {
            send({ type: 'event_skipped', title, date, reason: 'already exists' })
            skipped++; continue
          }
          const { error } = await supabase.from('events_base').insert({
            title, brewery_id: breweryId, event_date: date,
            start_time, end_time, cost: 0, description,
            is_recurring: false, is_recurring_biweekly: false, is_recurring_monthly: false, featured: false,
          })
          if (error) {
            send({ type: 'event_skipped', title, date, reason: error.message })
            skipped++
          } else {
            send({ type: 'event_added', title, date })
            eventsAdded++; eventSet.add(key)
          }
        }

        revalidatePath('/admin')
        revalidatePath('/admin/[region]', 'page')
        send({ type: 'done', eventsAdded, trucksAdded, skipped })
      } catch (err) {
        send({ type: 'error', message: String(err) })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  })
}
