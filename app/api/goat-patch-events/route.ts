import { NextRequest } from 'next/server'

export const maxDuration = 120

import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

const GOAT_PATCH_URL = 'https://www.goatpatchbrewing.com/events-food-trucks'

/** Verify the bearer token belongs to a platform admin. */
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

  const { data: profile } = await admin
    .from('profiles')
    .select('admin')
    .eq('id', user.id)
    .single()

  return Boolean(profile?.admin)
}

export type GoatPatchEvent = {
  type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error'
} | {
  type: 'event_added'; title: string; date: string
} | {
  type: 'event_skipped'; title: string; date: string; reason: string
} | {
  type: 'done'; added: number; skipped: number
} | {
  type: 'error'; message: string
}

type ParsedEvent = {
  title: string
  date: string        // YYYY-MM-DD
  start_time: string | null  // HH:MM:SS
  end_time: string | null    // HH:MM:SS
  cost: number | null
  description: string | null
}

async function fetchPageText(url: string): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' },
      redirect: 'follow',
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const html = await res.text()
    return html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 12000)
  } finally {
    clearTimeout(timer)
  }
}

async function extractEvents(
  pageText: string,
  locationHint: string,
  anthropic: Anthropic,
  today: string,
): Promise<ParsedEvent[]> {
  const response = await anthropic.messages.create({
    model: 'claude-haiku-5-5',
    max_tokens: 2000,
    messages: [{
      role: 'user',
      content:
        `Today is ${today}. The following is text scraped from the Goat Patch Brewing events page.\n\n` +
        `Goat Patch has three locations, each identified by a prefix before the event title:\n` +
        `  - "LC |" = Lincoln Center\n` +
        `  - "NG |" = North Gate\n` +
        `  - "MON |" = Monument\n\n` +
        `Extract ONLY upcoming events for the "${locationHint}" location. ` +
        `Match "${locationHint}" to its prefix (e.g. Lincoln Center → LC, North Gate → NG, Northgate → NG, Monument → MON) ` +
        `and return only events whose titles start with that prefix. ` +
        `Strip the prefix from the title in the output (e.g. "LC | Trivia Night" → title: "Trivia Night").\n\n` +
        `Return a JSON array (no markdown, raw JSON only). Each item:\n` +
        `{ "title": string, "date": "YYYY-MM-DD", "start_time": "HH:MM:SS" | null, "end_time": "HH:MM:SS" | null, "cost": number | null, "description": string | null }\n\n` +
        `Only include events with a clear date. Skip past events (before ${today}). If no events found, return [].\n\n` +
        `Page text:\n${pageText}`,
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '[]'
  // Strip markdown code fences if present
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    const parsed = JSON.parse(cleaned)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { breweryId, locationHint } = (await req.json()) as {
    breweryId?: string
    locationHint?: string
  }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })

  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.service_role ??
    process.env.SERVICE_ROLE

  if (!process.env.ANTHROPIC_API_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL || !serviceKey) {
    return Response.json({ error: 'Missing server env vars' }, { status: 500 })
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      function send(event: GoatPatchEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })
        const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey!)
        const today = new Date().toISOString().slice(0, 10)
        const locationLabel = locationHint?.trim() || 'this location'

        // 1. Fetch the events page
        send({ type: 'text', text: `Fetching ${GOAT_PATCH_URL}…`, level: 'normal' })
        let pageText: string
        try {
          pageText = await fetchPageText(GOAT_PATCH_URL)
        } catch (err) {
          send({ type: 'error', message: `Failed to fetch events page: ${String(err)}` })
          return
        }
        send({ type: 'text', text: `  got ${pageText.length} chars of page text`, level: 'muted' })

        if (pageText.length < 200) {
          send({ type: 'error', message: 'Page returned minimal content — it may require JavaScript to render. Try again or check the site manually.' })
          return
        }

        // 2. Use Claude to extract events for this location
        send({ type: 'text', text: `Extracting events for "${locationLabel}"…`, level: 'normal' })
        let events: ParsedEvent[]
        try {
          events = await extractEvents(pageText, locationLabel, anthropic, today)
        } catch (err) {
          send({ type: 'error', message: `Claude extraction failed: ${String(err)}` })
          return
        }
        send({ type: 'text', text: `  Claude found ${events.length} upcoming event(s)`, level: events.length > 0 ? 'success' : 'muted' })

        if (events.length === 0) {
          send({ type: 'text', text: 'No upcoming events found for this location.', level: 'muted' })
          send({ type: 'done', added: 0, skipped: 0 })
          return
        }

        // 3. Load existing events to deduplicate
        const { data: existing } = await supabase
          .from('events_base')
          .select('title, event_date')
          .eq('brewery_id', breweryId)

        const existingSet = new Set(
          (existing ?? []).map(e => `${(e.title as string).toLowerCase()}|${e.event_date as string}`)
        )

        // 4. Insert new events
        let added = 0
        let skipped = 0

        for (const event of events) {
          const key = `${event.title.toLowerCase()}|${event.date}`
          if (existingSet.has(key)) {
            send({ type: 'event_skipped', title: event.title, date: event.date, reason: 'already exists' })
            skipped++
            continue
          }

          if (!event.title || !event.date || !/^\d{4}-\d{2}-\d{2}$/.test(event.date)) {
            send({ type: 'event_skipped', title: event.title || '(no title)', date: event.date || '(no date)', reason: 'invalid data' })
            skipped++
            continue
          }

          const { error } = await supabase.from('events_base').insert({
            title: event.title,
            brewery_id: breweryId,
            event_date: event.date,
            start_time: event.start_time,
            end_time: event.end_time,
            cost: event.cost,
            description: event.description,
            is_recurring: false,
            is_recurring_biweekly: false,
            is_recurring_monthly: false,
            featured: false,
          })

          if (error) {
            send({ type: 'event_skipped', title: event.title, date: event.date, reason: `DB error: ${error.message}` })
            skipped++
          } else {
            send({ type: 'event_added', title: event.title, date: event.date })
            added++
          }
        }

        send({ type: 'done', added, skipped })
      } catch (err) {
        send({ type: 'error', message: String(err) })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  })
}
