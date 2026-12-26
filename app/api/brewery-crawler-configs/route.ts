import { NextRequest } from 'next/server'
import { verifyAdmin, getServiceClient } from '@/lib/crawlerUtils'
import type { SourceConfig } from '@/lib/crawlerTypes'

export const maxDuration = 30

/** GET — fetch both pipeline config rows (events + releases) for a brewery. */
export async function GET(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const breweryId = new URL(req.url).searchParams.get('breweryId')
  if (!breweryId) return Response.json({ error: 'breweryId is required' }, { status: 400 })

  const supabase = getServiceClient()
  if (!supabase) return Response.json({ error: 'Missing server env vars' }, { status: 500 })

  const { data, error } = await supabase
    .from('brewery_crawler_configs')
    .select('config_type, config, source_type, enabled, last_fetch_at, last_fetch_result, last_enrich_at, last_enrich_result, last_persist_at, last_persist_result, last_synced_at')
    .eq('brewery_id', breweryId)

  if (error) return Response.json({ error: error.message }, { status: 500 })

  function toMeta(row: Record<string, unknown> | null) {
    if (!row) return null
    const cfg = row.config as Record<string, unknown> | null
    return {
      ...row,
      events_page_url: (cfg?._adminEventsPageUrl as string | null) ?? null,
    }
  }

  const eventsRow = data?.find(r => r.config_type === 'events') ?? null
  const releasesRow = data?.find(r => r.config_type === 'releases') ?? null
  return Response.json({ events: toMeta(eventsRow as Record<string, unknown> | null), releases: toMeta(releasesRow as Record<string, unknown> | null) })
}

/** POST — upsert a crawler config for a brewery. */
export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const body = await req.json() as { breweryId?: string; configType?: string; config?: SourceConfig }
  const { breweryId, configType = 'events', config } = body

  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })
  if (!config?.type) return Response.json({ error: 'config.type is required' }, { status: 400 })
  if (configType !== 'events' && configType !== 'releases') {
    return Response.json({ error: 'configType must be "events" or "releases"' }, { status: 400 })
  }

  const supabase = getServiceClient()
  if (!supabase) return Response.json({ error: 'Missing server env vars' }, { status: 500 })

  const { error } = await supabase
    .from('brewery_crawler_configs')
    .upsert(
      {
        brewery_id: breweryId,
        config_type: configType,
        config,
        source_type: config.type,
        enabled: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'brewery_id,config_type' },
    )

  if (error) return Response.json({ error: error.message }, { status: 500 })

  return Response.json({ ok: true })
}

/** DELETE — remove a brewery's crawler config. */
export async function DELETE(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { searchParams } = new URL(req.url)
  const breweryId = searchParams.get('breweryId')
  const configType = searchParams.get('configType') ?? 'events'
  if (!breweryId) return Response.json({ error: 'breweryId is required' }, { status: 400 })

  const supabase = getServiceClient()
  if (!supabase) return Response.json({ error: 'Missing server env vars' }, { status: 500 })

  const { error } = await supabase
    .from('brewery_crawler_configs')
    .delete()
    .eq('brewery_id', breweryId)
    .eq('config_type', configType)

  if (error) return Response.json({ error: error.message }, { status: 500 })

  return Response.json({ ok: true })
}
