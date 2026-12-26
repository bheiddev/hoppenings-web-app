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

    log(`Loaded ${rows.length} enriched row(s) from staging`, 'muted')

    const events: ParsedEvent[] = []
    const trucks: ParsedTruck[] = []

    for (const row of rows) {
      // Only use enriched_data — null means enrichment marked this row as "skip"
      const data = row.enriched_data as { kind: 'event' | 'truck' } & Record<string, unknown>
      if (!data) continue
      if (data.kind === 'truck') {
        if (data.name && data.date) trucks.push({ name: data.name as string, date: data.date as string })
      } else {
        if (data.title && data.date) events.push(data as unknown as ParsedEvent)
      }
    }

    log(`${events.length} event(s), ${trucks.length} truck(s) ready to persist (${rows.length - events.length - trucks.length} skipped rows ignored)`)

    log('Loading existing events and trucks from DB for dedup…', 'muted')
    const existingEvents = await loadExistingEvents(supabase, breweryId)
    const existingTrucks = await loadExistingTrucks(supabase, breweryId)
    log(`  ${existingEvents.size} existing event(s), ${existingTrucks.size} existing truck(s) found`, 'muted')

    log('Inserting events…', 'muted')
    const { added: eventsAdded, skipped: eventsSkipped } =
      await insertEvents(supabase, breweryId, events, existingEvents, send)
    log(`  ${eventsAdded} added, ${eventsSkipped} duplicate(s) skipped`, 'muted')

    log('Inserting trucks…', 'muted')
    const { added: trucksAdded, skipped: trucksSkipped } =
      await insertTrucks(supabase, breweryId, trucks, existingTrucks, send)
    log(`  ${trucksAdded} added, ${trucksSkipped} duplicate(s) skipped`, 'muted')

    // Clear staging
    log('Clearing events_pipeline_staging…', 'muted')
    const { error: clearErr } = await supabase.from('events_pipeline_staging').delete().eq('brewery_id', breweryId)
    if (clearErr) log(`  Staging clear failed: ${clearErr.message}`, 'error')
    else log('  Staging cleared ✓', 'muted')

    log('Updating last_persist_at in brewery_crawler_configs…', 'muted')
    const now = new Date().toISOString()
    const { error: metaErr } = await supabase
      .from('brewery_crawler_configs')
      .update({
        last_persist_at: now,
        last_persist_result: { eventsAdded, trucksAdded, skipped: eventsSkipped + trucksSkipped },
        last_synced_at: now,
        last_sync_result: { eventsAdded, trucksAdded, skipped: eventsSkipped + trucksSkipped },
      })
      .eq('brewery_id', breweryId)
      .eq('config_type', 'events')
    if (metaErr) log(`  Metadata update failed: ${metaErr.message}`, 'error')
    else log('  Metadata updated ✓', 'muted')

    log('Revalidating admin cache…', 'muted')
    revalidateAdmin()
    log('  Admin cache revalidated ✓', 'muted')

    log(`✓ Persist complete — ${eventsAdded} event(s) added, ${trucksAdded} truck(s) added, ${eventsSkipped + trucksSkipped} duplicate(s) skipped`, 'success')
    send({ type: 'done', eventsAdded, trucksAdded, skipped: eventsSkipped + trucksSkipped })
  })
}
