import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export const maxDuration = 120

const ONTAP_URL = 'https://www.goatpatchbrewing.com/ontap'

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

export type GoatPatchOnTapEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'beer_added'; name: string }
  | { type: 'beer_skipped'; name: string; reason: string }
  | { type: 'done'; added: number; skipped: number }
  | { type: 'error'; message: string }

type ParsedBeer = {
  beer_name: string
  ABV: string | null
  Type: string | null
  description: string | null
}

async function fetchPageText(): Promise<string> {
  const res = await fetch(ONTAP_URL, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const html = await res.text()
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#\d+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 15_000)
}

async function extractBeers(pageText: string, anthropic: Anthropic): Promise<ParsedBeer[]> {
  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 2000,
    messages: [{
      role: 'user',
      content:
        `The following is text scraped from the Goat Patch Brewing "On Tap" page.\n\n` +
        `Extract all beers currently on tap. For each beer return:\n` +
        `{ "beer_name": string, "ABV": "X.X%" or null, "Type": style/type string or null, "description": string or null }\n\n` +
        `Only include actual beers (not food items, merchandise, or section headings).\n` +
        `Return a raw JSON array only — no markdown, no extra text.\n\n` +
        `Page text:\n${pageText}`,
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '[]'
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    const parsed = JSON.parse(cleaned)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { breweryId } = (await req.json()) as { breweryId?: string }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })

  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.service_role ??
    process.env.SERVICE_ROLE

  if (!process.env.ANTHROPIC_API_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL || !serviceKey) {
    return Response.json({ error: 'Missing server env vars' }, { status: 500 })
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      function send(event: GoatPatchOnTapEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })
        const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey!)
        const today = new Date().toISOString().slice(0, 10)

        // 1. Fetch the on-tap page
        send({ type: 'text', text: `Fetching ${ONTAP_URL}…`, level: 'normal' })
        let pageText: string
        try {
          pageText = await fetchPageText()
        } catch (err) {
          send({ type: 'error', message: `Failed to fetch on-tap page: ${String(err)}` })
          return
        }
        send({ type: 'text', text: `  got ${pageText.length} chars`, level: 'muted' })

        if (pageText.length < 100) {
          send({ type: 'error', message: 'Page returned minimal content — may require JavaScript.' })
          return
        }

        // 2. Claude extracts beers
        send({ type: 'text', text: 'Extracting beers with Claude…', level: 'normal' })
        let beers: ParsedBeer[]
        try {
          beers = await extractBeers(pageText, anthropic)
        } catch (err) {
          send({ type: 'error', message: `Claude extraction failed: ${String(err)}` })
          return
        }
        send({ type: 'text', text: `  found ${beers.length} beer(s)`, level: beers.length > 0 ? 'success' : 'muted' })

        if (beers.length === 0) {
          send({ type: 'text', text: 'No beers found on the page.', level: 'muted' })
          send({ type: 'done', added: 0, skipped: 0 })
          return
        }

        // 3. Load existing releases for this brewery to deduplicate
        const { data: existing } = await supabase
          .from('beer_releases')
          .select('beer_name')
          .eq('brewery_id', breweryId)

        const existingNames = new Set(
          (existing ?? []).map(r => (r.beer_name as string).toLowerCase().trim())
        )

        // 4. Insert new releases
        let added = 0
        let skipped = 0

        for (const beer of beers) {
          const name = beer.beer_name?.trim()
          if (!name) {
            send({ type: 'beer_skipped', name: '(unnamed)', reason: 'no name' })
            skipped++
            continue
          }

          if (existingNames.has(name.toLowerCase())) {
            send({ type: 'beer_skipped', name, reason: 'already exists' })
            skipped++
            continue
          }

          const { error } = await supabase.from('beer_releases').insert({
            beer_name: name,
            ABV: beer.ABV ?? null,
            Type: beer.Type ?? null,
            description: beer.description ?? null,
            brewery_id: breweryId,
            release_date: today,
          })

          if (error) {
            send({ type: 'beer_skipped', name, reason: `DB error: ${error.message}` })
            skipped++
          } else {
            send({ type: 'beer_added', name })
            added++
            existingNames.add(name.toLowerCase())
          }
        }

        send({ type: 'done', added, skipped })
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
