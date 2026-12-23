import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { revalidatePath } from 'next/cache'
import type { SyncEvent, ParsedEvent, ParsedTruck } from '@/lib/crawlerTypes'

export type SendFn = (event: SyncEvent) => void

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export async function verifyAdmin(token: string): Promise<boolean> {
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

/** Create a service-role Supabase client. Returns null if env vars are missing. */
export function getServiceClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.service_role ?? process.env.SERVICE_ROLE
  if (!url || !key) return null
  return createClient(url, key)
}

// ---------------------------------------------------------------------------
// SSE stream factory
// ---------------------------------------------------------------------------

/**
 * Creates an SSE Response. The handler receives a `send` function and runs
 * inside a try/catch — any thrown error is emitted as an error event.
 */
export function makeEventStream(
  handler: (send: SendFn) => Promise<void>,
): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      function send(event: SyncEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }
      try {
        await handler(send)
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

// ---------------------------------------------------------------------------
// Dedup + insert helpers
// ---------------------------------------------------------------------------

export async function loadExistingEvents(
  supabase: SupabaseClient,
  breweryId: string,
): Promise<Set<string>> {
  const { data } = await supabase.from('events_base').select('title, event_date').eq('brewery_id', breweryId)
  return new Set((data ?? []).map(e => `${(e.title as string).toLowerCase()}|${e.event_date as string}`))
}

export async function loadExistingTrucks(
  supabase: SupabaseClient,
  breweryId: string,
): Promise<Set<string>> {
  const { data } = await supabase.from('food_trucks').select('name, date').eq('brewery_id', breweryId)
  return new Set((data ?? []).map(r => `${(r.name as string).toLowerCase()}|${r.date as string}`))
}

export async function insertEvents(
  supabase: SupabaseClient,
  breweryId: string,
  events: ParsedEvent[],
  existingSet: Set<string>,
  send: SendFn,
): Promise<{ added: number; skipped: number }> {
  let added = 0, skipped = 0
  for (const event of events) {
    if (!event.title || !event.date || !/^\d{4}-\d{2}-\d{2}$/.test(event.date)) {
      send({ type: 'event_skipped', title: event.title || '(no title)', date: event.date || '(no date)', reason: 'invalid data' })
      skipped++; continue
    }
    const key = `${event.title.toLowerCase()}|${event.date}`
    if (existingSet.has(key)) {
      send({ type: 'event_skipped', title: event.title, date: event.date, reason: 'already exists' })
      skipped++; continue
    }
    const { error } = await supabase.from('events_base').insert({
      title: event.title,
      brewery_id: breweryId,
      event_date: event.date,
      start_time: event.start_time,
      end_time: event.end_time,
      cost: event.cost ?? 0,
      description: event.description,
      is_recurring: false,
      is_recurring_biweekly: false,
      is_recurring_monthly: false,
      featured: false,
    })
    if (error) {
      send({ type: 'event_skipped', title: event.title, date: event.date, reason: error.message })
      skipped++
    } else {
      send({ type: 'event_added', title: event.title, date: event.date })
      added++
      existingSet.add(key)
    }
  }
  return { added, skipped }
}

export async function insertTrucks(
  supabase: SupabaseClient,
  breweryId: string,
  trucks: ParsedTruck[],
  existingSet: Set<string>,
  send: SendFn,
): Promise<{ added: number; skipped: number }> {
  let added = 0, skipped = 0
  for (const truck of trucks) {
    const key = `${truck.name.toLowerCase()}|${truck.date}`
    if (existingSet.has(key)) {
      send({ type: 'truck_skipped', name: truck.name, date: truck.date, reason: 'already exists' })
      skipped++; continue
    }
    const { error } = await supabase.from('food_trucks').insert({
      brewery_id: breweryId,
      name: truck.name,
      date: truck.date,
      permanent: false,
    })
    if (error) {
      send({ type: 'truck_skipped', name: truck.name, date: truck.date, reason: error.message })
      skipped++
    } else {
      send({ type: 'truck_added', name: truck.name, date: truck.date })
      added++
      existingSet.add(key)
    }
  }
  return { added, skipped }
}

export function revalidateAdmin() {
  revalidatePath('/admin')
  revalidatePath('/admin/[region]', 'page')
}

// ---------------------------------------------------------------------------
// Shared text helpers
// ---------------------------------------------------------------------------

export function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
}

export function stripHtml(html: string): string | null {
  const text = decodeEntities(
    html
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      // Block-level and line-break elements → space so sentences don't merge
      .replace(/<\/?(p|div|li|ul|ol|h[1-6]|section|article|blockquote|br)[^>]*>/gi, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  )
  return text || null
}

/** Convert a UTC ISO string to Eastern Time date + time strings. */
export function toEastern(utcIso: string): { date: string; time: string } {
  return toTz(utcIso, 'America/New_York')
}

/** Convert a UTC ISO or Unix-ms timestamp to date + time in a given IANA timezone. */
export function toTz(input: string | number, timeZone: string): { date: string; time: string } {
  const d = typeof input === 'number' ? new Date(input) : new Date(input)
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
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
