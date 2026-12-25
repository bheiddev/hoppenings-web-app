import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import {
  verifyAdmin,
  getServiceClient,
  makeEventStream,
} from '@/lib/crawlerUtils'
import type { SourceConfig, ParsedEvent, ParsedTruck } from '@/lib/crawlerTypes'
import { fetchIcal } from '@/app/api/brewery-events-sync/sources/ical'
import { fetchElfsight } from '@/app/api/brewery-events-sync/sources/elfsight'
import { fetchTribe } from '@/app/api/brewery-events-sync/sources/tribe'
import { fetchWixSsr } from '@/app/api/brewery-events-sync/sources/wix-ssr'
import { fetchSquarespace } from '@/app/api/brewery-events-sync/sources/squarespace'
import { fetchHtmlPage } from '@/app/api/brewery-events-sync/sources/html-page'
import { fetchGoogleCalendar } from '@/app/api/brewery-events-sync/sources/google-calendar'
import { fetchTribeRss } from '@/app/api/brewery-events-sync/sources/tribe-rss'
import { fetchPopmenu } from '@/app/api/brewery-events-sync/sources/popmenu'
import { fetchWixEventsSitemap } from '@/app/api/brewery-events-sync/sources/wix-events-sitemap'
import { fetchPlaywrightRender } from '@/app/api/brewery-events-sync/sources/playwright-render'

export const maxDuration = 120

type StagedItem =
  | (ParsedEvent & { kind: 'event' })
  | (ParsedTruck & { kind: 'truck' })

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
    const today = new Date().toISOString().slice(0, 10)
    const log = (text: string, level?: 'normal' | 'muted' | 'success' | 'error') =>
      send({ type: 'text', text, level })

    // Load config from DB
    const { data: configRow, error: configErr } = await supabase
      .from('brewery_crawler_configs')
      .select('config, source_type')
      .eq('brewery_id', breweryId)
      .eq('config_type', 'events')
      .eq('enabled', true)
      .maybeSingle()

    if (configErr) throw new Error(configErr.message)
    if (!configRow) throw new Error('No enabled events config found — run Discover first.')

    const config = configRow.config as SourceConfig

    log(`Config loaded from DB: type=${config.type}`, 'muted')
    if ('pageUrl' in config) log(`  pageUrl: ${config.pageUrl}`, 'muted')
    if ('siteBase' in config) log(`  siteBase: ${config.siteBase}`, 'muted')
    if ('calendarIds' in config) log(`  calendarIds: ${config.calendarIds.join(', ')}`, 'muted')
    log(`Fetching from source: ${config.type}`)

    const needsAnthropic = new Set(['ical', 'tribe', 'tribe-rss', 'html-page', 'google-calendar', 'elfsight', 'wix-ssr', 'popmenu', 'squarespace', 'playwright-render']).has(config.type)
    // wix-events-sitemap does not need Anthropic
    const anthropic = needsAnthropic && process.env.ANTHROPIC_API_KEY
      ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
      : null

    let result: Awaited<ReturnType<typeof fetchIcal>>
    switch (config.type) {
      case 'ical': result = await fetchIcal(config, today, log, anthropic); break
      case 'elfsight': result = await fetchElfsight(config, today, log, anthropic); break
      case 'tribe': result = await fetchTribe(config, today, log, anthropic); break
      case 'wix-ssr': result = await fetchWixSsr(config.pageUrl, today, log, anthropic); break
      case 'squarespace': result = await fetchSquarespace(config, today, log); break
      case 'html-page': result = await fetchHtmlPage(config, today, log, anthropic!); break
      case 'google-calendar': result = await fetchGoogleCalendar(config, today, log, anthropic!); break
      case 'tribe-rss': result = await fetchTribeRss(config, today, log, anthropic!); break
      case 'popmenu': result = await fetchPopmenu(config, today, log, anthropic!); break
      case 'wix-events-sitemap': result = await fetchWixEventsSitemap(config, today, log); break
      case 'playwright-render': result = await fetchPlaywrightRender(config, today, log, anthropic!); break
      default: throw new Error(`Unknown source type: ${(config as SourceConfig).type}`)
    }

    const items: StagedItem[] = [
      ...result.events.map(e => ({ ...e, kind: 'event' as const })),
      ...result.trucks.map(t => ({ ...t, kind: 'truck' as const })),
    ]

    log(`Source returned ${result.events.length} event(s), ${result.trucks.length} truck(s)`)

    // Replace staging rows (idempotent)
    log('Clearing previous staging rows…', 'muted')
    const { error: delErr } = await supabase
      .from('events_pipeline_staging')
      .delete()
      .eq('brewery_id', breweryId)
    if (delErr) throw new Error(`Failed to clear staging: ${delErr.message}`)
    log('  events_pipeline_staging cleared ✓', 'muted')

    if (items.length > 0) {
      log(`Writing ${items.length} row(s) to events_pipeline_staging…`, 'muted')
      const rows = items.map(item => ({
        brewery_id: breweryId,
        stage: 'fetched',
        raw_data: item,
      }))
      const { error: insErr } = await supabase.from('events_pipeline_staging').insert(rows)
      if (insErr) throw new Error(`Failed to write staging: ${insErr.message}`)
      log(`  ${items.length} row(s) written ✓`, 'success')
    } else {
      log('  No items to stage', 'muted')
    }

    // Update metadata
    log('Updating last_fetch_at in brewery_crawler_configs…', 'muted')
    const { error: metaErr } = await supabase
      .from('brewery_crawler_configs')
      .update({
        last_fetch_at: new Date().toISOString(),
        last_fetch_result: { events: result.events.length, trucks: result.trucks.length },
      })
      .eq('brewery_id', breweryId)
      .eq('config_type', 'events')
    if (metaErr) log(`  Metadata update failed: ${metaErr.message}`, 'error')
    else log('  Metadata updated ✓', 'muted')

    log(`✓ Fetch complete — ${result.events.length} event(s), ${result.trucks.length} truck(s) staged`, 'success')
    send({ type: 'done', eventsAdded: result.events.length, trucksAdded: result.trucks.length, skipped: 0 })
  })
}
