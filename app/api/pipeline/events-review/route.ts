import { NextRequest } from 'next/server'
import { verifyAdmin, getServiceClient, loadExistingEvents, loadExistingTrucks } from '@/lib/crawlerUtils'

export const maxDuration = 30

export type ReviewItem = {
  title: string
  date: string
  start_time: string | null
  kind: 'event' | 'truck'
  isDuplicate: boolean
}

export async function GET(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const breweryId = new URL(req.url).searchParams.get('breweryId')
  if (!breweryId) return Response.json({ error: 'breweryId is required' }, { status: 400 })

  const supabase = getServiceClient()
  if (!supabase) return Response.json({ error: 'Missing server env vars' }, { status: 500 })

  const { data: staged, error } = await supabase
    .from('events_pipeline_staging')
    .select('raw_data, enriched_data')
    .eq('brewery_id', breweryId)

  if (error) return Response.json({ error: error.message }, { status: 500 })

  const existing = await loadExistingEvents(supabase, breweryId)
  const existingTrucks = await loadExistingTrucks(supabase, breweryId)

  const items: ReviewItem[] = (staged ?? [])
    .map(row => {
      const data = (row.enriched_data ?? row.raw_data) as Record<string, unknown> | null
      if (!data) return null
      const title = (data.title as string) ?? ''
      const date = (data.date as string) ?? ''
      if (!title || !date) return null
      const kind = (data.kind as 'event' | 'truck') ?? 'event'
      const key = `${title.toLowerCase()}|${date}`
      const isDuplicate = kind === 'truck' ? existingTrucks.has(key) : existing.has(key)
      return { title, date, start_time: (data.start_time as string | null) ?? null, kind, isDuplicate }
    })
    .filter(Boolean) as ReviewItem[]

  // Sort: new first, then by date
  items.sort((a, b) => {
    if (a.isDuplicate !== b.isDuplicate) return a.isDuplicate ? 1 : -1
    return a.date.localeCompare(b.date)
  })

  return Response.json({ items })
}
