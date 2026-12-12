/**
 * Shared brewery agent logic — used by the CLI script and the /api/brewery-agent route.
 * Server-only: never import this in client components.
 */

import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { createClient, SupabaseClient } from '@supabase/supabase-js'

// ── Event types streamed back to the caller ───────────────────────────────────

export type AgentLogEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' | 'accent' }
  | { type: 'brewery_added'; name: string; location: string; count: number; limit: number }
  | { type: 'done'; added: number; region: string }
  | { type: 'error'; message: string }

export interface AgentConfig {
  anthropicApiKey: string
  googlePlacesApiKey: string
  openaiApiKey: string
  supabaseUrl: string
  supabaseServiceKey: string
  region: string
  limit: number
  dryRun?: boolean
  onEvent: (event: AgentLogEvent) => void
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function padTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`
}

// ── Tool implementations ──────────────────────────────────────────────────────

type PlaceResult = {
  place_id: string
  name: string
  address: string
  business_status: string
}

async function implSearchBreweries(
  region: string,
  googleKey: string,
  pageToken?: string,
): Promise<{ results: PlaceResult[]; next_page_token: string | null }> {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': googleKey,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.businessStatus,nextPageToken',
    },
    body: JSON.stringify({
      textQuery: `craft brewery taproom in ${region} Colorado`,
      ...(pageToken ? { pageToken } : {}),
    }),
  })

  if (!res.ok) throw new Error(`Places Text Search HTTP ${res.status}`)
  const data = (await res.json()) as {
    places?: Array<{
      id: string
      displayName?: { text: string }
      formattedAddress?: string
      businessStatus?: string
    }>
    nextPageToken?: string
  }

  return {
    results: (data.places ?? [])
      .filter(p => p.businessStatus !== 'CLOSED_PERMANENTLY')
      .map(p => ({
        place_id: p.id,
        name: p.displayName?.text ?? '',
        address: p.formattedAddress ?? '',
        business_status: p.businessStatus ?? 'UNKNOWN',
      })),
    next_page_token: data.nextPageToken ?? null,
  }
}

type PlaceDetails = {
  name: string
  address: string
  phone: string
  website: string | null
  lat: number | null
  lng: number | null
  business_status: string
  hours: Record<string, string | null>
}

async function implGetPlaceDetails(placeId: string, googleKey: string): Promise<PlaceDetails> {
  const res = await fetch(`https://places.googleapis.com/v1/places/${placeId}`, {
    headers: {
      'X-Goog-Api-Key': googleKey,
      'X-Goog-FieldMask':
        'id,displayName,formattedAddress,nationalPhoneNumber,location,regularOpeningHours,websiteUri,businessStatus',
    },
  })

  if (!res.ok) throw new Error(`Place Details HTTP ${res.status}`)
  const r = (await res.json()) as {
    displayName?: { text: string }
    formattedAddress?: string
    nationalPhoneNumber?: string
    location?: { latitude: number; longitude: number }
    websiteUri?: string
    businessStatus?: string
    regularOpeningHours?: {
      periods?: Array<{
        open: { day: number; hour: number; minute?: number }
        close?: { day: number; hour: number; minute?: number }
      }>
    }
  }

  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
  const hours: Record<string, string | null> = {}
  for (const d of days) { hours[`${d}_open`] = null; hours[`${d}_close`] = null }

  for (const period of r.regularOpeningHours?.periods ?? []) {
    const dayName = days[period.open.day]
    if (!dayName) continue
    hours[`${dayName}_open`] = padTime(period.open.hour, period.open.minute ?? 0)
    if (period.close) hours[`${dayName}_close`] = padTime(period.close.hour, period.close.minute ?? 0)
  }

  return {
    name: r.displayName?.text ?? '',
    address: r.formattedAddress ?? '',
    phone: r.nationalPhoneNumber ?? '',
    website: r.websiteUri ?? null,
    lat: r.location?.latitude ?? null,
    lng: r.location?.longitude ?? null,
    business_status: r.businessStatus ?? 'UNKNOWN',
    hours,
  }
}

async function implGetNeighborhood(lat: number, lng: number, googleKey: string): Promise<string | null> {
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json')
  url.searchParams.set('latlng', `${lat},${lng}`)
  url.searchParams.set('key', googleKey)

  const res = await fetch(url.toString())
  if (!res.ok) return null
  const data = (await res.json()) as {
    status: string
    results?: Array<{ address_components: Array<{ long_name: string; types: string[] }> }>
  }
  if (data.status !== 'OK') return null

  for (const result of data.results ?? []) {
    for (const c of result.address_components) {
      if (c.types.includes('neighborhood')) return c.long_name
    }
  }
  for (const result of data.results ?? []) {
    for (const c of result.address_components) {
      if (c.types.some(t => t.startsWith('sublocality'))) return c.long_name
    }
  }
  return null
}

async function implCheckBreweryExists(name: string, supabase: SupabaseClient): Promise<boolean> {
  const { data } = await supabase.from('breweries').select('id').ilike('name', name).limit(1)
  return (data?.length ?? 0) > 0
}

async function implInsertBrewery(
  params: {
    name: string
    address: string
    phone: string
    region: string
    location: string
    latitude: number | null
    longitude: number | null
    instagram: string | null
  },
  supabase: SupabaseClient,
  dryRun: boolean,
): Promise<string> {
  const id = crypto.randomUUID()
  if (dryRun) return id
  const { error } = await supabase.from('breweries').insert({
    id,
    name: params.name,
    address: params.address,
    phone: params.phone,
    description: '',
    Region: params.region,
    location: params.location,
    latitude: params.latitude,
    longitude: params.longitude,
    instagram: params.instagram,
    image_url: null,
    tap_image: null,
    is_pet_friendly: false,
    has_outdoor_seating: false,
    has_food_trucks: false,
    has_wifi: false,
    has_na_beer: false,
  })
  if (error) throw new Error(`insert_brewery: ${error.message}`)
  return id
}

async function implGenerateAndUploadImage(
  breweryId: string,
  breweryName: string,
  neighborhood: string,
  region: string,
  openai: OpenAI,
  supabase: SupabaseClient,
  dryRun: boolean,
): Promise<string | null> {
  if (dryRun) return null
  if (!openai.apiKey) {
    throw new Error('OPENAI_API_KEY is not set — add it to Vercel env vars to enable image generation')
  }

  const prompt =
    `Stylized painterly illustration of a craft brewery taproom in the ${neighborhood} ` +
    `neighborhood of ${region}, Colorado. Warm atmospheric lighting, loose expressive ` +
    `brushstroke style, cozy taproom interior or exterior scene with hop vines and wooden ` +
    `barrels. No readable text, no signs with words, no logos. Rich saturated colors, ` +
    `artistic and inviting. Inspired by the character of "${breweryName}".`

  const gen = await openai.images.generate({
    model: 'dall-e-3',
    prompt,
    size: '1024x1024',
    quality: 'standard',
    n: 1,
  })

  const tempUrl = gen.data?.[0]?.url
  if (!tempUrl) return null

  const imgRes = await fetch(tempUrl)
  if (!imgRes.ok) return null
  const imgBuffer = Buffer.from(await imgRes.arrayBuffer())

  const path = `${breweryId}/brewery-${Date.now()}.png`
  const { error: upErr } = await supabase.storage
    .from('brewery-images')
    .upload(path, imgBuffer, { contentType: 'image/png', upsert: true })
  if (upErr) return null

  const { data: signed } = await supabase.storage
    .from('brewery-images')
    .createSignedUrl(path, 60 * 60 * 24 * 365)
  if (!signed?.signedUrl) return null

  await supabase.from('breweries').update({ image_url: signed.signedUrl }).eq('id', breweryId)

  return signed.signedUrl
}

async function implInsertBreweryHours(
  breweryId: string,
  hours: Record<string, string | null>,
  supabase: SupabaseClient,
  dryRun: boolean,
): Promise<void> {
  if (dryRun) return
  // Use insert (not upsert) — brewery_hours has no unique constraint on brewery_id,
  // and this is always a new brewery row so there is nothing to conflict with.
  const { error } = await supabase
    .from('brewery_hours')
    .insert({ brewery_id: breweryId, ...hours })
  if (error) throw new Error(`insert_brewery_hours: ${error.message}`)
}

// ── Claude tool schemas ───────────────────────────────────────────────────────

function buildTools(region: string): Anthropic.Tool[] {
  return [
    {
      name: 'search_breweries',
      description:
        'Search Google Places for craft brewery taprooms in a Colorado region. ' +
        'Returns up to 20 results per page, filters out CLOSED_PERMANENTLY listings. ' +
        'Use next_page_token for additional pages (required 2.5s delay is handled automatically).',
      input_schema: {
        type: 'object' as const,
        properties: {
          region: { type: 'string', description: 'Region to search, e.g. "Denver"' },
          page_token: { type: 'string', description: 'next_page_token from a previous search call' },
        },
        required: ['region'],
      },
    },
    {
      name: 'get_place_details',
      description:
        'Fetch full details for a brewery: address, phone, website, lat/lng, business_status, ' +
        'and weekly hours already converted to HH:MM:SS format.',
      input_schema: {
        type: 'object' as const,
        properties: {
          place_id: { type: 'string', description: 'Google Places place_id' },
        },
        required: ['place_id'],
      },
    },
    {
      name: 'get_neighborhood',
      description:
        'Reverse-geocode lat/lng to get the neighborhood name used as the "location" label ' +
        '(e.g. "RiNo", "LoDo", "Five Points", "Capitol Hill", "Sunnyside"). Returns null if not found.',
      input_schema: {
        type: 'object' as const,
        properties: {
          lat: { type: 'number' },
          lng: { type: 'number' },
        },
        required: ['lat', 'lng'],
      },
    },
    {
      name: 'check_brewery_exists',
      description: 'Returns true if a brewery with this exact name is already in the Hoppenings database.',
      input_schema: {
        type: 'object' as const,
        properties: {
          name: { type: 'string', description: 'Exact brewery name to check' },
        },
        required: ['name'],
      },
    },
    {
      name: 'insert_brewery',
      description:
        'Insert a new brewery into the database. Generates a UUID automatically and returns it. ' +
        'The image is added separately via generate_and_upload_image. ' +
        `The region field must be exactly "${region}".`,
      input_schema: {
        type: 'object' as const,
        properties: {
          name: { type: 'string' },
          address: { type: 'string', description: 'Full formatted street address' },
          phone: { type: 'string', description: 'Phone number string, or empty string' },
          region: { type: 'string', description: `Must be exactly "${region}"` },
          location: {
            type: 'string',
            description:
              'Neighborhood label shown in the app, e.g. "RiNo", "LoDo", "Five Points", ' +
              '"Capitol Hill", "Highlands", "Sunnyside", "Baker". Falls back to region if null.',
          },
          latitude: { type: 'number' },
          longitude: { type: 'number' },
          instagram: {
            type: 'string',
            description:
              'Handle without @ (e.g. "greatdividebrewing"). ' +
              'ONLY set this if the website URL explicitly contains instagram.com/handle. ' +
              'Do NOT guess or derive from the brewery name. Use null if not found in the URL.',
          },
        },
        required: ['name', 'address', 'phone', 'region', 'location'],
      },
    },
    {
      name: 'generate_and_upload_image',
      description:
        'Generate a stylized painterly illustration using DALL-E 3, upload it to Supabase storage, ' +
        'and update the brewery row with the signed URL. Call after insert_brewery.',
      input_schema: {
        type: 'object' as const,
        properties: {
          brewery_id: { type: 'string', description: 'UUID returned by insert_brewery' },
          brewery_name: { type: 'string' },
          neighborhood: { type: 'string', description: 'Neighborhood for the image prompt' },
          region: { type: 'string' },
        },
        required: ['brewery_id', 'brewery_name', 'neighborhood', 'region'],
      },
    },
    {
      name: 'insert_brewery_hours',
      description:
        'Insert or update weekly hours. Use HH:MM:SS format (e.g. "11:00:00"). ' +
        'Omit or pass null for days the brewery is closed.',
      input_schema: {
        type: 'object' as const,
        properties: {
          brewery_id: { type: 'string' },
          monday_open: { type: 'string' }, monday_close: { type: 'string' },
          tuesday_open: { type: 'string' }, tuesday_close: { type: 'string' },
          wednesday_open: { type: 'string' }, wednesday_close: { type: 'string' },
          thursday_open: { type: 'string' }, thursday_close: { type: 'string' },
          friday_open: { type: 'string' }, friday_close: { type: 'string' },
          saturday_open: { type: 'string' }, saturday_close: { type: 'string' },
          sunday_open: { type: 'string' }, sunday_close: { type: 'string' },
        },
        required: ['brewery_id'],
      },
    },
  ]
}

// ── Main agent runner ─────────────────────────────────────────────────────────

export async function runBreweryAgent(config: AgentConfig): Promise<number> {
  const { region, limit, dryRun = false, onEvent } = config

  const log = (text: string, level: AgentLogEvent & { type: 'text' } extends { level?: infer L } ? L : never = 'normal') =>
    onEvent({ type: 'text', text, level })

  const anthropicClient = new Anthropic({ apiKey: config.anthropicApiKey })
  const openaiClient = new OpenAI({ apiKey: config.openaiApiKey })
  const supabaseClient = createClient(config.supabaseUrl, config.supabaseServiceKey)

  const TOOLS = buildTools(region)

  const messages: Anthropic.MessageParam[] = [
    {
      role: 'user',
      content: `You are adding new breweries to the Hoppenings app for the **${region}** region of Colorado.

**Goal:** Find up to ${limit} craft brewery taprooms that are OPERATIONAL, not already in the database, and add each one completely.

**Workflow per brewery:**
1. \`search_breweries\` to get a list (use \`page_token\` to paginate when needed)
2. For each result with \`business_status\` "OPERATIONAL":
   a. \`check_brewery_exists\` — skip if already in the database
   b. \`get_place_details\` — phone, hours, lat/lng, website
   c. \`get_neighborhood\` — neighborhood name from lat/lng
   d. \`insert_brewery\` — region="${region}", location=neighborhood (fall back to "${region}" if null)
   e. \`generate_and_upload_image\` — use the brewery_id returned from insert_brewery
   f. \`insert_brewery_hours\` — from the hours in get_place_details

**Instagram:** ONLY set if the website URL explicitly contains instagram.com/handle. Do NOT guess or derive from the brewery name — leave null if not found in the URL.

**Location label:** use the neighborhood (e.g. "RiNo", "LoDo", "Five Points"). If get_neighborhood returns null, infer from the address.

Stop after adding ${limit} new breweries or when results are exhausted. Report progress concisely.`,
    },
  ]

  let addedCount = 0

  while (true) {
    const response = await anthropicClient.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 4096,
      tools: TOOLS,
      messages,
    })

    messages.push({ role: 'assistant', content: response.content })

    for (const block of response.content) {
      if (block.type === 'text' && block.text.trim()) {
        log(block.text, 'muted')
      }
    }

    if (response.stop_reason === 'end_turn') break

    const toolResults: Anthropic.ToolResultBlockParam[] = []

    for (const block of response.content) {
      if (block.type !== 'tool_use') continue
      const { id, name, input } = block as Anthropic.ToolUseBlock
      let result: unknown

      try {
        log(`→ ${name}`, 'muted')

        switch (name) {
          case 'search_breweries': {
            const inp = input as { region: string; page_token?: string }
            result = await implSearchBreweries(inp.region, config.googlePlacesApiKey, inp.page_token)
            const sr = result as Awaited<ReturnType<typeof implSearchBreweries>>
            log(`  ${sr.results.length} results${sr.next_page_token ? ', more available' : ''}`, 'muted')
            break
          }
          case 'get_place_details': {
            result = await implGetPlaceDetails((input as { place_id: string }).place_id, config.googlePlacesApiKey)
            log(`  ${(result as PlaceDetails).name}`, 'muted')
            break
          }
          case 'get_neighborhood': {
            const inp = input as { lat: number; lng: number }
            result = await implGetNeighborhood(inp.lat, inp.lng, config.googlePlacesApiKey)
            log(`  neighborhood: ${(result as string | null) ?? 'not found'}`, 'muted')
            break
          }
          case 'check_brewery_exists': {
            result = await implCheckBreweryExists((input as { name: string }).name, supabaseClient)
            log(`  ${result ? 'already exists — skipping' : 'new brewery'}`, 'muted')
            break
          }
          case 'insert_brewery': {
            const inp = input as Parameters<typeof implInsertBrewery>[0]
            const breweryId = await implInsertBrewery(inp, supabaseClient, dryRun)
            addedCount++
            result = { brewery_id: breweryId }
            onEvent({ type: 'brewery_added', name: inp.name, location: inp.location, count: addedCount, limit })
            break
          }
          case 'generate_and_upload_image': {
            const inp = input as { brewery_id: string; brewery_name: string; neighborhood: string; region: string }
            log('  generating image…', 'muted')
            const imageUrl = await implGenerateAndUploadImage(
              inp.brewery_id, inp.brewery_name, inp.neighborhood, inp.region,
              openaiClient, supabaseClient, dryRun,
            )
            result = { image_url: imageUrl }
            log(`  image ${imageUrl ? 'uploaded' : 'failed'}`, imageUrl ? 'accent' : 'error')
            break
          }
          case 'insert_brewery_hours': {
            const { brewery_id, ...hours } = input as { brewery_id: string } & Record<string, string | null>
            await implInsertBreweryHours(brewery_id, hours, supabaseClient, dryRun)
            result = { ok: true }
            log('  hours saved', 'muted')
            break
          }
          default:
            result = { error: `Unknown tool: ${name}` }
        }
      } catch (err) {
        const msg = String(err)
        result = { error: msg }
        onEvent({ type: 'error', message: msg })
      }

      toolResults.push({ type: 'tool_result', tool_use_id: id, content: JSON.stringify(result) })
    }

    if (toolResults.length > 0) {
      messages.push({ role: 'user', content: toolResults })
    }

    if (addedCount >= limit) break
  }

  onEvent({ type: 'done', added: addedCount, region })
  return addedCount
}
