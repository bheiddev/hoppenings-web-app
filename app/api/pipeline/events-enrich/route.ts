import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { verifyAdmin, getServiceClient, makeEventStream } from '@/lib/crawlerUtils'
import { enrichEvents, fillMissingDescriptions, applyBusinessRules } from '@/app/api/brewery-events-sync/sources/_enrich'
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

    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })

    // Separate events from trucks (trucks pass through unchanged)
    const eventRows = rows.filter(r => (r.raw_data as { kind: string }).kind === 'event')
    const truckRows = rows.filter(r => (r.raw_data as { kind: string }).kind === 'truck')
    log(`Loaded ${rows.length} staged row(s): ${eventRows.length} event(s), ${truckRows.length} truck(s)`)

    // Enrich event titles (category + display title)
    log(`Sending ${eventRows.length} event name(s) to Claude Haiku for categorisation…`, 'muted')
    const eventNames = eventRows.map(r => (r.raw_data as ParsedEvent).title ?? '')
    const enriched = await enrichEvents(eventNames, anthropic, msg => log(msg, 'muted'))
    log('  Categorisation complete', 'muted')

    // Build enriched events, filtering out 'skip' category
    let enrichedEvents: (ParsedEvent & { kind: 'event' })[] = []
    let skipCount = 0
    let reclassifiedAsTruck = 0
    for (const row of eventRows) {
      const raw = row.raw_data as ParsedEvent & { kind: 'event' }
      const entry = enriched.get(raw.title ?? '')
      if (!entry || entry.category === 'skip') {
        log(`  SKIP  "${raw.title}"`, 'muted')
        skipCount++
        continue
      }
      if (entry.category === 'food_truck') {
        log(`  TRUCK "${raw.title}" → "${entry.title}"`, 'muted')
        reclassifiedAsTruck++
        truckRows.push({
          id: row.id,
          raw_data: { kind: 'truck', name: entry.title, date: raw.date },
        })
        continue
      }
      log(`  EVENT "${raw.title}" → "${entry.title}"`, 'muted')
      enrichedEvents.push({
        ...raw,
        title: entry.title,
        description: entry.description ?? raw.description,
        _origTitle: raw.title,  // used below to match back to staging row ID
      } as ParsedEvent & { kind: 'event'; _origTitle: string })
    }
    log(`${enrichedEvents.length} event(s) kept, ${reclassifiedAsTruck} reclassified as truck, ${skipCount} skipped`)

    // Fill missing descriptions
    if (enrichedEvents.some(e => !e.description?.trim())) {
      enrichedEvents = (await fillMissingDescriptions(enrichedEvents, anthropic, msg => log(msg, 'muted'))) as (ParsedEvent & { kind: 'event' })[]
    }

    // Apply business rules: charity + "$X off" → cost=0, paragraph breaks around URLs
    enrichedEvents = applyBusinessRules(enrichedEvents) as (ParsedEvent & { kind: 'event' })[]

    // Update all rows to 'enriched'
    const eventUpdates = enrichedEvents.map(e => ({
      id: eventRows.find(r => (r.raw_data as ParsedEvent).title === (e as ParsedEvent & { _origTitle?: string })._origTitle || (r.raw_data as ParsedEvent).title === e.title)?.id,
      enriched_data: e,
    })).filter(u => u.id)

    const truckUpdates = truckRows.map(r => ({
      id: r.id,
      enriched_data: r.raw_data,
    }))

    log(`Writing enriched data to ${eventUpdates.length + truckUpdates.length} staging row(s)…`, 'muted')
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
    log(`  ${eventUpdates.length + truckUpdates.length} row(s) marked enriched, ${skippedIds.length} marked skipped ✓`, 'muted')

    log('Updating last_enrich_at in brewery_crawler_configs…', 'muted')
    const { error: metaErr } = await supabase
      .from('brewery_crawler_configs')
      .update({
        last_enrich_at: new Date().toISOString(),
        last_enrich_result: { enriched: enrichedEvents.length, trucks: truckRows.length, skipped: skippedIds.length },
      })
      .eq('brewery_id', breweryId)
      .eq('config_type', 'events')
    if (metaErr) log(`  Metadata update failed: ${metaErr.message}`, 'error')
    else log('  Metadata updated ✓', 'muted')

    log(`✓ Enrichment complete — ${enrichedEvents.length} event(s), ${truckRows.length} truck(s), ${skippedIds.length} skipped`, 'success')
    send({ type: 'done', eventsAdded: enrichedEvents.length, trucksAdded: truckRows.length, skipped: skippedIds.length })
  })
}
