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
import type { SourceConfig } from '@/lib/crawlerTypes'
import { fetchIcal } from '@/app/api/brewery-events-sync/sources/ical'
import { fetchElfsight } from '@/app/api/brewery-events-sync/sources/elfsight'
import { fetchTribe } from '@/app/api/brewery-events-sync/sources/tribe'
import { fetchWixSsr } from '@/app/api/brewery-events-sync/sources/wix-ssr'
import { fetchSquarespace } from '@/app/api/brewery-events-sync/sources/squarespace'
import { fetchHtmlPage } from '@/app/api/brewery-events-sync/sources/html-page'
import { fetchGoogleCalendar } from '@/app/api/brewery-events-sync/sources/google-calendar'
import { fetchTribeRss } from '@/app/api/brewery-events-sync/sources/tribe-rss'
import { fetchPopmenu } from '@/app/api/brewery-events-sync/sources/popmenu'
import { fillMissingDescriptions } from '@/app/api/brewery-events-sync/sources/_enrich'

export const maxDuration = 300

const ANTHROPIC_TYPES = new Set<SourceConfig['type']>([
  'ical', 'tribe', 'tribe-rss', 'html-page', 'google-calendar', 'elfsight', 'wix-ssr', 'popmenu', 'squarespace',
])

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { regionLabel } = (await req.json()) as { regionLabel?: string }
  if (!regionLabel?.trim()) return Response.json({ error: 'regionLabel is required' }, { status: 400 })

  const supabase = getServiceClient()
  if (!supabase) return Response.json({ error: 'Missing server env vars' }, { status: 500 })

  const anthropicKey = process.env.ANTHROPIC_API_KEY
  if (!anthropicKey) return Response.json({ error: 'Missing ANTHROPIC_API_KEY' }, { status: 500 })

  return makeEventStream(async (send) => {
    const log = (text: string, level?: 'normal' | 'muted' | 'success' | 'error') =>
      send({ type: 'text', text, level })

    // Load all breweries in this region that have an enabled config
    const { data: rows, error: fetchError } = await supabase
      .from('brewery_crawler_configs')
      .select('brewery_id, config, breweries!inner(name, Region)')
      .eq('config_type', 'events')
      .eq('enabled', true)
      .eq('breweries.Region', regionLabel)

    if (fetchError) throw new Error(fetchError.message)

    type Row = { brewery_id: string; config: SourceConfig; breweries: { name: string } | { name: string }[] }
    const configs = (rows ?? []) as unknown as Row[]

    if (configs.length === 0) {
      log(`No enabled crawler configs found for ${regionLabel}.`, 'muted')
      send({ type: 'done', eventsAdded: 0, trucksAdded: 0, skipped: 0 })
      return
    }

    log(`Found ${configs.length} configured ${configs.length === 1 ? 'brewery' : 'breweries'} in ${regionLabel}.`)

    const today = new Date().toISOString().slice(0, 10)
    const anthropic = new Anthropic({ apiKey: anthropicKey })

    let totalEventsAdded = 0
    let totalTrucksAdded = 0
    let totalSkipped = 0

    for (const row of configs) {
      const breweryName = Array.isArray(row.breweries) ? row.breweries[0]?.name : row.breweries?.name
      const config = row.config
      log(`\n→ ${breweryName} (${config.type})`)

      try {
        const needsAnthropic = ANTHROPIC_TYPES.has(config.type)
        const ai = needsAnthropic ? anthropic : null

        let result: Awaited<ReturnType<typeof fetchIcal>>
        switch (config.type) {
          case 'ical':
            result = await fetchIcal(config, today, log, ai)
            break
          case 'elfsight':
            result = await fetchElfsight(config, today, log, ai)
            break
          case 'tribe':
            result = await fetchTribe(config, today, log, ai)
            break
          case 'wix-ssr':
            result = await fetchWixSsr(config.pageUrl, today, log, ai)
            break
          case 'squarespace':
            result = await fetchSquarespace(config, today, log)
            break
          case 'html-page':
            result = await fetchHtmlPage(config, today, log, anthropic)
            break
          case 'google-calendar':
            result = await fetchGoogleCalendar(config, today, log, anthropic)
            break
          case 'tribe-rss':
            result = await fetchTribeRss(config, today, log, anthropic)
            break
          case 'popmenu':
            result = await fetchPopmenu(config, today, log, anthropic)
            break
          default:
            log(`  Unknown source type: ${(config as SourceConfig).type}`, 'error')
            continue
        }

        if (ai && result.events.some(e => !e.description?.trim())) {
          result = {
            ...result,
            events: await fillMissingDescriptions(result.events, anthropic, msg => log(msg, 'muted')),
          }
        }

        const existingEvents = await loadExistingEvents(supabase, row.brewery_id)
        const existingTrucks = await loadExistingTrucks(supabase, row.brewery_id)

        const { added: eventsAdded, skipped: eventsSkipped } =
          await insertEvents(supabase, row.brewery_id, result.events, existingEvents, send)
        const { added: trucksAdded, skipped: trucksSkipped } =
          await insertTrucks(supabase, row.brewery_id, result.trucks, existingTrucks, send)

        totalEventsAdded += eventsAdded
        totalTrucksAdded += trucksAdded
        totalSkipped += eventsSkipped + trucksSkipped

        const summary = [
          eventsAdded > 0 ? `${eventsAdded} event${eventsAdded !== 1 ? 's' : ''} added` : null,
          trucksAdded > 0 ? `${trucksAdded} truck${trucksAdded !== 1 ? 's' : ''} added` : null,
          eventsAdded === 0 && trucksAdded === 0 ? 'nothing new' : null,
        ].filter(Boolean).join(', ')
        log(`  ✓ ${summary}`, 'success')

        // Update last_synced_at
        await supabase
          .from('brewery_crawler_configs')
          .update({
            last_synced_at: new Date().toISOString(),
            last_sync_result: { eventsAdded, trucksAdded, skipped: eventsSkipped + trucksSkipped },
          })
          .eq('brewery_id', row.brewery_id)

      } catch (err) {
        log(`  ✗ ${String(err)}`, 'error')
        await supabase
          .from('brewery_crawler_configs')
          .update({
            last_synced_at: new Date().toISOString(),
            last_sync_result: { error: String(err) },
          })
          .eq('brewery_id', row.brewery_id)
      }
    }

    revalidateAdmin()
    send({ type: 'done', eventsAdded: totalEventsAdded, trucksAdded: totalTrucksAdded, skipped: totalSkipped })
  })
}
