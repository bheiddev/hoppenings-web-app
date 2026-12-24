import { NextRequest } from 'next/server'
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

  const { breweryId } = (await req.json()) as { breweryId?: string }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })

  const supabase = getServiceClient()
  if (!supabase) return Response.json({ error: 'Missing server env vars' }, { status: 500 })

  return makeEventStream(async (send) => {
    const log = (text: string, level?: 'normal' | 'muted' | 'success' | 'error') =>
      send({ type: 'text', text, level })

    const { data: rows, error: fetchErr } = await supabase
      .from('events_pipeline_staging')
      .select('enriched_data, raw_data')
      .eq('brewery_id', breweryId)
      .eq('stage', 'enriched')

    if (fetchErr) throw new Error(fetchErr.message)
    if (!rows || rows.length === 0) throw new Error('Nothing enriched to persist — run Enrich first.')

    const events: ParsedEvent[] = []
    const trucks: ParsedTruck[] = []

    for (const row of rows) {
      // Use enriched_data if present, fall back to raw_data
      const data = (row.enriched_data ?? row.raw_data) as { kind: 'event' | 'truck' } & Record<string, unknown>
      if (!data) continue
      if (data.kind === 'truck') {
        if (data.name && data.date) trucks.push({ name: data.name as string, date: data.date as string })
      } else {
        if (data.title && data.date) events.push(data as unknown as ParsedEvent)
      }
    }

    log(`Persisting ${events.length} event(s), ${trucks.length} truck(s)…`)

    const existingEvents = await loadExistingEvents(supabase, breweryId)
    const existingTrucks = await loadExistingTrucks(supabase, breweryId)

    const { added: eventsAdded, skipped: eventsSkipped } =
      await insertEvents(supabase, breweryId, events, existingEvents, send)
    const { added: trucksAdded, skipped: trucksSkipped } =
      await insertTrucks(supabase, breweryId, trucks, existingTrucks, send)

    // Clear staging
    await supabase.from('events_pipeline_staging').delete().eq('brewery_id', breweryId)

    const now = new Date().toISOString()
    await supabase
      .from('brewery_crawler_configs')
      .update({
        last_persist_at: now,
        last_persist_result: { eventsAdded, trucksAdded, skipped: eventsSkipped + trucksSkipped },
        last_synced_at: now,
        last_sync_result: { eventsAdded, trucksAdded, skipped: eventsSkipped + trucksSkipped },
      })
      .eq('brewery_id', breweryId)
      .eq('config_type', 'events')

    revalidateAdmin()
    log(`✓ ${eventsAdded} event(s) added, ${trucksAdded} truck(s) added`, 'success')
    send({ type: 'done', eventsAdded, trucksAdded, skipped: eventsSkipped + trucksSkipped })
  })
}
