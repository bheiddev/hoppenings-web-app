import { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { revalidatePath } from 'next/cache'

export const maxDuration = 60

const ELFSIGHT_BOOT =
  'https://core.service.elfsight.com/p/boot/' +
  '?page=https%3A%2F%2Fwww.nazarethbrewco.com%2Feventcalendar' +
  '&w=0c171464-a172-4afe-b968-f35b8e3bd482'

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

/** Weekday abbreviation → JS Date.getDay() index (0=Sun) */
const DAY_INDEX: Record<string, number> = { su: 0, mo: 1, tu: 2, we: 3, th: 4, fr: 5, sa: 6 }

/** How many days ahead to expand recurring events */
const RECURRING_HORIZON_DAYS = 90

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

export type NazarethBrewEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'event_added'; title: string; date: string }
  | { type: 'event_skipped'; title: string; date: string; reason: string }
  | { type: 'done'; added: number; skipped: number }
  | { type: 'error'; message: string }

type ElfsightEvent = {
  id: string
  name: string
  start: { type: string; date: string; time: string }
  end: { type: string; date: string; time: string }
  repeatPeriod: 'noRepeat' | 'weeklyOn' | 'custom'
  repeatWeeklyOnDays: string[]
  repeatEnds: 'never' | 'onDate' | 'onOccurrences'
  repeatEndsDate: string | null
  exceptions: string[]
  description: string
  isAllDay: boolean
}

type ExpandedEvent = {
  title: string
  date: string        // YYYY-MM-DD
  start_time: string | null
  end_time: string | null
  description: string | null
}

function stripHtml(html: string): string | null {
  const text = html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text || null
}

function padTime(hhmm: string): string {
  if (!hhmm) return '00:00:00'
  const parts = hhmm.split(':')
  return `${(parts[0] ?? '00').padStart(2, '0')}:${(parts[1] ?? '00').padStart(2, '0')}:00`
}

function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T00:00:00`)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Expand an Elfsight event definition into concrete date occurrences within [today, horizon]. */
function expandEvent(e: ElfsightEvent, today: string, horizon: string): ExpandedEvent[] {
  const title = e.name.trim()
  const description = stripHtml(e.description)
  const startTime = e.isAllDay ? null : padTime(e.start.time)
  const endTime = e.isAllDay ? null : padTime(e.end.time)
  const exceptionSet = new Set(e.exceptions ?? [])

  if (e.repeatPeriod === 'noRepeat') {
    const date = e.start.date
    if (date >= today && date <= horizon && !exceptionSet.has(date)) {
      return [{ title, date, start_time: startTime, end_time: endTime, description }]
    }
    return []
  }

  // Recurring — weeklyOn / custom with weekday list
  const targetDays = new Set(
    (e.repeatWeeklyOnDays ?? []).map(d => DAY_INDEX[d]).filter(d => d !== undefined)
  )
  if (targetDays.size === 0) return []

  const repeatEnd =
    e.repeatEnds === 'onDate' && e.repeatEndsDate
      ? (e.repeatEndsDate < horizon ? e.repeatEndsDate : horizon)
      : horizon

  const results: ExpandedEvent[] = []
  // Walk from today to repeatEnd
  const start = new Date(`${today}T00:00:00`)
  const end = new Date(`${repeatEnd}T00:00:00`)
  for (const cur = new Date(start); cur <= end; cur.setDate(cur.getDate() + 1)) {
    if (targetDays.has(cur.getDay())) {
      const dateStr = cur.toISOString().slice(0, 10)
      if (!exceptionSet.has(dateStr)) {
        results.push({ title, date: dateStr, start_time: startTime, end_time: endTime, description })
      }
    }
  }
  return results
}

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { breweryId } = (await req.json()) as { breweryId?: string }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.service_role ?? process.env.SERVICE_ROLE
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !serviceKey) {
    return Response.json({ error: 'Missing server env vars' }, { status: 500 })
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      function send(event: NazarethBrewEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey!)
        const today = new Date().toISOString().slice(0, 10)
        const horizon = addDays(today, RECURRING_HORIZON_DAYS)

        // 1. Fetch Elfsight widget data
        send({ type: 'text', text: 'Fetching Elfsight event calendar…', level: 'normal' })
        const res = await fetch(ELFSIGHT_BOOT, { headers: HEADERS, signal: AbortSignal.timeout(15_000) })
        if (!res.ok) { send({ type: 'error', message: `HTTP ${res.status} from Elfsight` }); return }

        const json = await res.json() as {
          data?: { widgets?: Record<string, { data?: { settings?: { events?: ElfsightEvent[] } } }> }
        }
        const rawEvents: ElfsightEvent[] =
          json.data?.widgets?.['0c171464-a172-4afe-b968-f35b8e3bd482']?.data?.settings?.events ?? []

        send({ type: 'text', text: `  ${rawEvents.length} event definitions loaded`, level: 'muted' })

        // 2. Expand recurring events into concrete dates
        const expanded: ExpandedEvent[] = []
        for (const e of rawEvents) {
          expanded.push(...expandEvent(e, today, horizon))
        }
        // Stable sort by date
        expanded.sort((a, b) => a.date.localeCompare(b.date))
        send({ type: 'text', text: `  ${expanded.length} upcoming occurrence(s) after expansion`, level: 'muted' })

        if (expanded.length === 0) {
          send({ type: 'done', added: 0, skipped: 0 })
          return
        }

        // 3. Load existing events for dedup
        const { data: existing } = await supabase
          .from('events_base').select('title, event_date').eq('brewery_id', breweryId)
        const existingSet = new Set(
          (existing ?? []).map(e => `${(e.title as string).toLowerCase()}|${e.event_date as string}`)
        )

        // 4. Insert new events
        let added = 0, skipped = 0

        for (const event of expanded) {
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
            start_time: event.start_time,
            end_time: event.end_time,
            cost: 0,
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

        revalidatePath('/admin')
        revalidatePath('/admin/[region]', 'page')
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
