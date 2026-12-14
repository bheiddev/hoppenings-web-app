import { NextRequest } from 'next/server'

// Image generation via images.edit() can take 60–90 s per brewery.
// Set the max to 300 s (Vercel Pro limit) so multi-brewery runs don't time out.
export const maxDuration = 300
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { runBreweryAgent, AgentLogEvent } from '@/lib/breweryAgent'

/** Verify the bearer token belongs to a platform admin. */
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

  const { data: profile } = await admin
    .from('profiles')
    .select('admin')
    .eq('id', user.id)
    .single()

  return Boolean(profile?.admin)
}

export async function POST(req: NextRequest) {
  // ── Auth ──────────────────────────────────────────────────────────────────
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  // ── Parse body ────────────────────────────────────────────────────────────
  const { region, limit = 10, placeIds } = (await req.json()) as {
    region?: string
    limit?: number
    placeIds?: string[]
  }
  if (!region?.trim()) return Response.json({ error: 'region is required' }, { status: 400 })

  // ── Env check ─────────────────────────────────────────────────────────────
  // Match the same multi-name fallback pattern used in supabaseAdmin.ts
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.service_role ??
    process.env.SERVICE_ROLE

  const missingVars = [
    ['ANTHROPIC_API_KEY', process.env.ANTHROPIC_API_KEY],
    ['GOOGLE_PLACES_API_KEY', process.env.GOOGLE_PLACES_API_KEY],
    ['NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL],
    ['SUPABASE_SERVICE_ROLE_KEY / service_role', serviceKey],
  ]
    .filter(([, v]) => !v)
    .map(([k]) => k)

  if (missingVars.length > 0) {
    return Response.json(
      { error: `Missing server env vars: ${missingVars.join(', ')}` },
      { status: 500 },
    )
  }

  // OPENAI_API_KEY is optional — images are skipped if not set
  const openaiApiKey = process.env.OPENAI_API_KEY ?? ''

  // ── SSE stream ────────────────────────────────────────────────────────────
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      function send(event: AgentLogEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        await runBreweryAgent({
          anthropicApiKey: process.env.ANTHROPIC_API_KEY!,
          googlePlacesApiKey: process.env.GOOGLE_PLACES_API_KEY!,
          openaiApiKey,
          supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!,
          supabaseServiceKey: serviceKey!,
          region,
          limit: Math.min(Math.max(1, limit), 50),
          placeIds: Array.isArray(placeIds) ? placeIds.filter(Boolean) : undefined,
          dryRun: false,
          onEvent: send,
        })
      } catch (err) {
        send({ type: 'error', message: String(err) })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  })
}
