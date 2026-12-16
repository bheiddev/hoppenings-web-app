import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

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

  const { data: profile } = await admin
    .from('profiles').select('admin').eq('id', user.id).single()

  return Boolean(profile?.admin)
}

export type PeaksNPinesEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'event_added'; title: string; date: string }
  | { type: 'event_skipped'; title: string; date: string; reason: string }
  | { type: 'done'; added: number; skipped: number }
  | { type: 'error'; message: string }

type ParsedEvent = {
  title: string
  date: string        // YYYY-MM-DD
  start_time: string | null
  end_time: string | null
  cost: number | null
  description: string | null
}

async function fetchPageHtml(pageUrl: string): Promise<string> {
  const res = await fetch(pageUrl, {
    headers: HEADERS,
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${pageUrl}`)
  return res.text()
}

async function extractEventsWithClaude(
  html: string,
  pageUrl: string,
  today: string,
  anthropic: Anthropic,
): Promise<ParsedEvent[]> {
  // Send up to 30k chars — events section is usually near the bottom
  const snippet = html.length > 30_000
    ? html.slice(html.length - 30_000)
    : html

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 3000,
    messages: [{
      role: 'user',
      content:
        `The following is HTML from a brewery website events page: ${pageUrl}\n` +
        `Today's date is ${today}. Extract all upcoming events (on or after today).\n` +
        `For each event return a JSON object with these fields:\n` +
        `  title: string — event name\n` +
        `  date: "YYYY-MM-DD" — event date\n` +
        `  start_time: "HH:MM:SS" or null — 24-hour time\n` +
        `  end_time: "HH:MM:SS" or null — 24-hour time if shown\n` +
        `  cost: number or null — 0 if free, dollar amount if paid\n` +
        `  description: string or null — brief description if present\n` +
        `Return a raw JSON array only. No markdown, no explanation.\n` +
        `Skip events that have already passed (before ${today}).\n\n` +
        `HTML:\n${snippet}`,
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '[]'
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

  const { breweryId, pageUrl } = (await req.json()) as {
    breweryId?: string
    pageUrl?: string
  }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })
  if (!pageUrl?.trim()) return Response.json({ error: 'pageUrl is required' }, { status: 400 })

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
      function send(event: PeaksNPinesEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })
        const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey!)
        const today = new Date().toISOString().slice(0, 10)

        // 1. Fetch page HTML
        send({ type: 'text', text: `Fetching ${pageUrl}…`, level: 'normal' })
        let html: string
        try {
          html = await fetchPageHtml(pageUrl)
          send({ type: 'text', text: `  got ${html.length.toLocaleString()} chars`, level: 'muted' })
        } catch (err) {
          send({ type: 'error', message: `Failed to fetch page: ${String(err)}` })
          return
        }

        // 2. Extract events via Claude
        send({ type: 'text', text: 'Extracting events with Claude…', level: 'normal' })
        let events: ParsedEvent[]
        try {
          events = await extractEventsWithClaude(html, pageUrl, today, anthropic)
        } catch (err) {
          send({ type: 'error', message: `Extraction failed: ${String(err)}` })
          return
        }
        send({ type: 'text', text: `  found ${events.length} upcoming event(s)`, level: events.length > 0 ? 'success' : 'muted' })

        if (events.length === 0) {
          send({ type: 'done', added: 0, skipped: 0 })
          return
        }

        // 3. Load existing events for deduplication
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
          if (!event.title || !event.date || !/^\d{4}-\d{2}-\d{2}$/.test(event.date)) {
            send({ type: 'event_skipped', title: event.title || '(no title)', date: event.date || '(no date)', reason: 'invalid data' })
            skipped++
            continue
          }

          const key = `${event.title.toLowerCase()}|${event.date}`
          if (existingSet.has(key)) {
            send({ type: 'event_skipped', title: event.title, date: event.date, reason: 'already exists' })
            skipped++
            continue
          }

          const { error } = await supabase.from('events_base').insert({
            title: event.title,
            brewery_id: breweryId,
            event_date: event.date,
            start_time: event.start_time ?? null,
            end_time: event.end_time ?? null,
            cost: event.cost ?? 0,
            description: event.description ?? null,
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
            existingSet.add(key)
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
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  })
}
