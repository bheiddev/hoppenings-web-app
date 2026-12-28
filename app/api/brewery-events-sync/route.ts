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
import { fetchIcal } from './sources/ical'
import { fetchElfsight } from './sources/elfsight'
import { fetchTribe } from './sources/tribe'
import { fetchWixSsr } from './sources/wix-ssr'
import { fetchSquarespace } from './sources/squarespace'
import { fetchHtmlPage } from './sources/html-page'
import { fetchGoogleCalendar } from './sources/google-calendar'
import { fetchTribeRss } from './sources/tribe-rss'
import { fetchPopmenu } from './sources/popmenu'
import { fillMissingDescriptions, applyBusinessRules } from './sources/_enrich'

export const maxDuration = 120

const ANTHROPIC_TYPES = new Set<SourceConfig['type']>(['ical', 'tribe', 'tribe-rss', 'html-page', 'google-calendar', 'elfsight', 'wix-ssr', 'popmenu', 'squarespace'])

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const body = await req.json() as { breweryId?: string; config?: SourceConfig }
  const { breweryId, config } = body

  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })
  if (!config?.type) return Response.json({ error: 'config.type is required' }, { status: 400 })

  const supabase = getServiceClient()
  if (!supabase) return Response.json({ error: 'Missing server env vars' }, { status: 500 })

  if (ANTHROPIC_TYPES.has(config.type) && !process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: 'ANTHROPIC_API_KEY is required for this source type' }, { status: 500 })
  }

  return makeEventStream(async (send) => {
    const today = new Date().toISOString().slice(0, 10)
    const log = (text: string, level?: 'normal' | 'muted' | 'success' | 'error') =>
      send({ type: 'text', text, level })

    const anthropic = ANTHROPIC_TYPES.has(config.type)
      ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })
      : null

    let result: Awaited<ReturnType<typeof fetchIcal>>
    switch (config.type) {
      case 'ical':
        result = await fetchIcal(config, today, log, anthropic)
        break
      case 'elfsight':
        result = await fetchElfsight(config, today, log, anthropic)
        break
      case 'tribe':
        result = await fetchTribe(config, today, log, anthropic)
        break
      case 'wix-ssr':
        result = await fetchWixSsr(config.pageUrl, today, log, anthropic)
        break
      case 'squarespace':
        result = await fetchSquarespace(config, today, log)
        break
      case 'html-page':
        result = await fetchHtmlPage(config, today, log, anthropic!)
        break
      case 'google-calendar':
        result = await fetchGoogleCalendar(config, today, log, anthropic!)
        break
      case 'tribe-rss':
        result = await fetchTribeRss(config, today, log, anthropic!)
        break
      case 'popmenu':
        result = await fetchPopmenu(config, today, log, anthropic!)
        break
      default:
        throw new Error(`Unknown source type: ${(config as SourceConfig).type}`)
    }

    // Fill any null descriptions before inserting
    if (anthropic && result.events.some(e => !e.description?.trim())) {
      result = {
        ...result,
        events: await fillMissingDescriptions(result.events, anthropic, msg => log(msg, 'muted')),
      }
    }

    // Apply business rules: charity + "$X off" → cost=0, paragraph breaks around URLs
    result = { ...result, events: applyBusinessRules(result.events) }

    const existingEvents = await loadExistingEvents(supabase, breweryId)
    const existingTrucks = await loadExistingTrucks(supabase, breweryId)

    const { added: eventsAdded, skipped: eventsSkipped } =
      await insertEvents(supabase, breweryId, result.events, existingEvents, send)
    const { added: trucksAdded, skipped: trucksSkipped } =
      await insertTrucks(supabase, breweryId, result.trucks, existingTrucks, send)

    revalidateAdmin()
    send({ type: 'done', eventsAdded, trucksAdded, skipped: eventsSkipped + trucksSkipped })
  })
}
