import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { verifyAdmin, getServiceClient, makeEventStream } from '@/lib/crawlerUtils'
import { enrichEvents, fillMissingDescriptions } from '@/app/api/brewery-events-sync/sources/_enrich'
import type { ParsedEvent } from '@/lib/crawlerTypes'

export const maxDuration = 120

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { breweryId } = (await req.json()) as { breweryId?: string }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })

  const supabase = getServiceClient()
  if (!supabase) return Response.json({ error: 'Missing server env vars' }, { status: 500 })

  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: 'ANTHROPIC_API_KEY is required' }, { status: 500 })
  }

  return makeEventStream(async (send) => {
    const log = (text: string, level?: 'normal' | 'muted' | 'success' | 'error') =>
      send({ type: 'text', text, level })

    const { data: rows, error: fetchErr } = await supabase
      .from('events_pipeline_staging')
      .select('id, raw_data')
      .eq('brewery_id', breweryId)
      .eq('stage', 'fetched')

    if (fetchErr) throw new Error(fetchErr.message)
    if (!rows || rows.length === 0) throw new Error('Nothing staged to enrich — run Fetch first.')

    log(`Enriching ${rows.length} staged item(s)…`)

    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })

    // Separate events from trucks (trucks pass through unchanged)
    const eventRows = rows.filter(r => (r.raw_data as { kind: string }).kind === 'event')
    const truckRows = rows.filter(r => (r.raw_data as { kind: string }).kind === 'truck')

    // Enrich event titles (category + display title)
    const eventNames = eventRows.map(r => (r.raw_data as ParsedEvent).title ?? '')
    const enriched = await enrichEvents(eventNames, anthropic)

    // Build enriched events, filtering out 'skip' category
    let enrichedEvents: (ParsedEvent & { kind: 'event' })[] = []
    for (const row of eventRows) {
      const raw = row.raw_data as ParsedEvent & { kind: 'event' }
      const entry = enriched.get(raw.title ?? '')
      if (!entry || entry.category === 'skip') continue
      if (entry.category === 'food_truck') {
        // Re-categorize as truck
        truckRows.push({
          id: row.id,
          raw_data: { kind: 'truck', name: entry.title, date: raw.date },
        })
        continue
      }
      enrichedEvents.push({
        ...raw,
        title: entry.title,
        description: entry.description ?? raw.description,
      })
    }

    // Fill missing descriptions
    if (enrichedEvents.some(e => !e.description?.trim())) {
      enrichedEvents = (await fillMissingDescriptions(enrichedEvents, anthropic, msg => log(msg, 'muted'))) as (ParsedEvent & { kind: 'event' })[]
    }

    log(`${enrichedEvents.length} event(s) enriched, ${truckRows.length} truck(s) passed through`)

    // Update all rows to 'enriched'
    const eventUpdates = enrichedEvents.map(e => ({
      id: eventRows.find(r => (r.raw_data as ParsedEvent).title === (e as ParsedEvent & { _origTitle?: string })._origTitle || (r.raw_data as ParsedEvent).title === e.title)?.id,
      enriched_data: e,
    })).filter(u => u.id)

    const truckUpdates = truckRows.map(r => ({
      id: r.id,
      enriched_data: r.raw_data,
    }))

    // Batch update staging rows
    for (const { id, enriched_data } of [...eventUpdates, ...truckUpdates]) {
      if (!id) continue
      await supabase
        .from('events_pipeline_staging')
        .update({ stage: 'enriched', enriched_data, enriched_at: new Date().toISOString() })
        .eq('id', id)
    }

    // Mark skipped rows as enriched with null enriched_data (so persist ignores them)
    const processedIds = new Set([
      ...eventUpdates.map(u => u.id),
      ...truckUpdates.map(u => u.id),
    ])
    const skippedIds = rows.filter(r => !processedIds.has(r.id)).map(r => r.id)
    for (const id of skippedIds) {
      await supabase
        .from('events_pipeline_staging')
        .update({ stage: 'enriched', enriched_at: new Date().toISOString() })
        .eq('id', id)
    }

    await supabase
      .from('brewery_crawler_configs')
      .update({
        last_enrich_at: new Date().toISOString(),
        last_enrich_result: { enriched: enrichedEvents.length, trucks: truckRows.length, skipped: skippedIds.length },
      })
      .eq('brewery_id', breweryId)
      .eq('config_type', 'events')

    log(`✓ Enrichment complete`, 'success')
    send({ type: 'done', eventsAdded: enrichedEvents.length, trucksAdded: truckRows.length, skipped: skippedIds.length })
  })
}
