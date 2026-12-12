#!/usr/bin/env node
/**
 * Hoppenings Brewery Agent
 *
 * Uses Claude (tool use) to find craft breweries in a Colorado region via Google
 * Places, generate stylized DALL-E 3 images, and insert them into the database.
 *
 * Usage:
 *   npx tsx scripts/add-breweries-agent.ts --region Denver [--limit 10] [--dry-run]
 *
 * Required env vars (in .env.local or environment):
 *   ANTHROPIC_API_KEY         Claude agent orchestrator
 *   GOOGLE_PLACES_API_KEY     Google Places + Geocoding APIs
 *   OPENAI_API_KEY            DALL-E 3 image generation
 *   NEXT_PUBLIC_SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { createClient } from '@supabase/supabase-js'

// ── Load .env.local (simple parser; does not override existing env vars) ──────
try {
  const raw = readFileSync(join(process.cwd(), '.env.local'), 'utf-8')
  for (const line of raw.split('\n')) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/)
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["'](.*)["']$/, '$1')
    }
  }
} catch { /* env already set or .env.local missing */ }

// ── CLI args ──────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2)
function getArg(flag: string): string | undefined {
  const i = argv.indexOf(flag)
  return i >= 0 ? argv[i + 1] : undefined
}

const REGION = getArg('--region') ?? argv.find(a => !a.startsWith('-'))
const LIMIT = parseInt(getArg('--limit') ?? '10', 10)
const DRY_RUN = argv.includes('--dry-run')

if (!REGION) {
  console.error(
    'Usage: npx tsx scripts/add-breweries-agent.ts --region Denver [--limit 10] [--dry-run]',
  )
  process.exit(1)
}

// ── Env validation ────────────────────────────────────────────────────────────
const ENV = {
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY ?? '',
  GOOGLE_PLACES_API_KEY: process.env.GOOGLE_PLACES_API_KEY ?? '',
  OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? '',
  SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
  SUPABASE_SERVICE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
}

const MISSING_ENV: Record<string, string> = {
  ANTHROPIC_API_KEY: 'ANTHROPIC_API_KEY',
  GOOGLE_PLACES_API_KEY: 'GOOGLE_PLACES_API_KEY',
  OPENAI_API_KEY: 'OPENAI_API_KEY',
  SUPABASE_URL: 'NEXT_PUBLIC_SUPABASE_URL',
  SUPABASE_SERVICE_KEY: 'SUPABASE_SERVICE_ROLE_KEY',
}
for (const [k, v] of Object.entries(ENV)) {
  if (!v) { console.error(`Missing required env var: ${MISSING_ENV[k]}`); process.exit(1) }
}

// ── API clients ───────────────────────────────────────────────────────────────
const anthropic = new Anthropic({ apiKey: ENV.ANTHROPIC_API_KEY })
const openai = new OpenAI({ apiKey: ENV.OPENAI_API_KEY })
const supabase = createClient(ENV.SUPABASE_URL, ENV.SUPABASE_SERVICE_KEY)

// ── Tool implementations ──────────────────────────────────────────────────────

type PlaceResult = { place_id: string; name: string; address: string; business_status: string }

async function implSearchBreweries(
  region: string,
  pageToken?: string,
): Promise<{ results: PlaceResult[]; next_page_token: string | null }> {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': ENV.GOOGLE_PLACES_API_KEY,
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

async function implGetPlaceDetails(placeId: string): Promise<PlaceDetails> {
  const res = await fetch(`https://places.googleapis.com/v1/places/${placeId}`, {
    headers: {
      'X-Goog-Api-Key': ENV.GOOGLE_PLACES_API_KEY,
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
    const pad = (h: number, m: number) => `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:00`
    hours[`${dayName}_open`] = pad(period.open.hour, period.open.minute ?? 0)
    if (period.close) hours[`${dayName}_close`] = pad(period.close.hour, period.close.minute ?? 0)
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

async function implGetNeighborhood(lat: number, lng: number): Promise<string | null> {
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json')
  url.searchParams.set('latlng', `${lat},${lng}`)
  url.searchParams.set('key', ENV.GOOGLE_PLACES_API_KEY)

  const res = await fetch(url.toString())
  if (!res.ok) return null
  const data = (await res.json()) as { status: string; results?: Array<{ address_components: Array<{ long_name: string; types: string[] }> }> }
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

async function implCheckBreweryExists(name: string): Promise<boolean> {
  const { data } = await supabase.from('breweries').select('id').ilike('name', name).limit(1)
  return (data?.length ?? 0) > 0
}

async function implInsertBrewery(params: {
  name: string
  address: string
  phone: string
  region: string
  location: string
  latitude: number | null
  longitude: number | null
  instagram: string | null
}): Promise<string> {
  const id = crypto.randomUUID()
  if (DRY_RUN) {
    console.log('  [dry-run] insert_brewery:', { id: `${id.slice(0, 8)}…`, ...params })
    return id
  }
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
): Promise<string | null> {
  if (DRY_RUN) {
    console.log('  [dry-run] generate_image:', breweryName)
    return null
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
  if (upErr) { console.error('  Upload error:', upErr.message); return null }

  const { data: signed } = await supabase.storage
    .from('brewery-images')
    .createSignedUrl(path, 60 * 60 * 24 * 365)
  if (!signed?.signedUrl) return null

  // Update the brewery row now that we have the signed URL
  const { error: updErr } = await supabase
    .from('breweries')
    .update({ image_url: signed.signedUrl })
    .eq('id', breweryId)
  if (updErr) console.error('  image_url update error:', updErr.message)

  return signed.signedUrl
}

async function implInsertBreweryHours(
  breweryId: string,
  hours: Record<string, string | null>,
): Promise<void> {
  if (DRY_RUN) { console.log('  [dry-run] insert_hours:', breweryId); return }
  const { error } = await supabase
    .from('brewery_hours')
    .upsert({ brewery_id: breweryId, ...hours }, { onConflict: 'brewery_id' })
  if (error) throw new Error(`insert_brewery_hours: ${error.message}`)
}

// ── Claude tool schemas ───────────────────────────────────────────────────────

const TOOLS: Anthropic.Tool[] = [
  {
    name: 'search_breweries',
    description:
      'Search Google Places for craft brewery taprooms in a Colorado region. ' +
      'Returns up to 20 results per page. Automatically removes CLOSED_PERMANENTLY listings. ' +
      'Use next_page_token for additional pages (wait is handled automatically).',
    input_schema: {
      type: 'object' as const,
      properties: {
        region: { type: 'string', description: 'Region to search, e.g. "Denver"' },
        page_token: {
          type: 'string',
          description: 'next_page_token from a previous search call for pagination',
        },
      },
      required: ['region'],
    },
  },
  {
    name: 'get_place_details',
    description:
      'Fetch full details for a brewery: formatted address, phone, website, ' +
      'lat/lng, business_status, and weekly hours already converted to HH:MM:SS format.',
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
      'Reverse-geocode lat/lng to get the neighborhood name used as the ' +
      '"location" label in the app (e.g. "RiNo", "LoDo", "Five Points", ' +
      '"Capitol Hill", "Sunnyside", "Highlands"). Returns null if not found.',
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
    description:
      'Returns true if a brewery with this name is already in the Hoppenings database. ' +
      'Uses case-insensitive exact name match.',
    input_schema: {
      type: 'object' as const,
      properties: {
        name: { type: 'string', description: 'Brewery name to check' },
      },
      required: ['name'],
    },
  },
  {
    name: 'insert_brewery',
    description:
      'Insert a new brewery into the database. Auto-generates a UUID and returns it. ' +
      'The image is added separately — call generate_and_upload_image after this using the returned id.',
    input_schema: {
      type: 'object' as const,
      properties: {
        name: { type: 'string', description: 'Brewery name' },
        address: { type: 'string', description: 'Full formatted street address' },
        phone: {
          type: 'string',
          description: 'Phone number string (e.g. "(720) 123-4567"), or empty string if unavailable',
        },
        region: {
          type: 'string',
          description: `Must exactly match the region passed to this agent: "${REGION}"`,
        },
        location: {
          type: 'string',
          description:
            'Neighborhood label shown in the app, e.g. "RiNo", "LoDo", "Five Points", ' +
            '"Capitol Hill", "Highlands", "Sunnyside", "Baker", "Globeville". ' +
            'Fall back to the region name if neighborhood is unavailable.',
        },
        latitude: { type: 'number', description: 'Latitude from place details' },
        longitude: { type: 'number', description: 'Longitude from place details' },
        instagram: {
          type: 'string',
          description:
            'Instagram handle without @ (e.g. "greatdividebrewing"). ' +
            'Infer from website URL if it contains instagram.com/handle, ' +
            'otherwise derive from the brewery name. Use null if truly unknown.',
        },
      },
      required: ['name', 'address', 'phone', 'region', 'location'],
    },
  },
  {
    name: 'generate_and_upload_image',
    description:
      'Generate a stylized painterly illustration for the brewery using DALL-E 3, ' +
      'upload it to Supabase storage, and update the brewery row with the signed URL. ' +
      'Call this after insert_brewery using the brewery_id it returned.',
    input_schema: {
      type: 'object' as const,
      properties: {
        brewery_id: { type: 'string', description: 'UUID returned by insert_brewery' },
        brewery_name: { type: 'string', description: 'Brewery name for the image prompt' },
        neighborhood: { type: 'string', description: 'Neighborhood name for the image prompt' },
        region: { type: 'string', description: 'City/region for context in the prompt' },
      },
      required: ['brewery_id', 'brewery_name', 'neighborhood', 'region'],
    },
  },
  {
    name: 'insert_brewery_hours',
    description:
      'Insert or update weekly hours for a brewery. ' +
      'Provide open/close times in HH:MM:SS format (e.g. "11:00:00", "22:00:00"). ' +
      'Omit or pass null for days the brewery is closed. ' +
      'Hours come from the get_place_details response.',
    input_schema: {
      type: 'object' as const,
      properties: {
        brewery_id: { type: 'string' },
        monday_open: { type: 'string' },
        monday_close: { type: 'string' },
        tuesday_open: { type: 'string' },
        tuesday_close: { type: 'string' },
        wednesday_open: { type: 'string' },
        wednesday_close: { type: 'string' },
        thursday_open: { type: 'string' },
        thursday_close: { type: 'string' },
        friday_open: { type: 'string' },
        friday_close: { type: 'string' },
        saturday_open: { type: 'string' },
        saturday_close: { type: 'string' },
        sunday_open: { type: 'string' },
        sunday_close: { type: 'string' },
      },
      required: ['brewery_id'],
    },
  },
]

// ── Agent loop ────────────────────────────────────────────────────────────────

type ToolResult = Anthropic.ToolResultBlockParam

async function runAgent(): Promise<void> {
  console.log('\n🍺 Hoppenings Brewery Agent')
  console.log(`   Region : ${REGION}`)
  console.log(`   Limit  : ${LIMIT}`)
  console.log(`   Mode   : ${DRY_RUN ? 'DRY RUN (no DB writes)' : 'LIVE'}\n`)

  const messages: Anthropic.MessageParam[] = [
    {
      role: 'user',
      content: `You are adding new breweries to the Hoppenings app for the **${REGION}** region of Colorado.

**Goal:** Find up to ${LIMIT} craft brewery taprooms that are OPERATIONAL, not already in the database, and add each one with complete information.

**Workflow per brewery:**
1. \`search_breweries\` to get a list (use \`page_token\` to paginate when needed)
2. For each result with \`business_status\` of "OPERATIONAL":
   a. \`check_brewery_exists\` — skip if already in the database
   b. \`get_place_details\` — phone, hours, lat/lng, website
   c. \`get_neighborhood\` — use lat/lng to get the neighborhood name
   d. \`insert_brewery\` — region="${REGION}", location=neighborhood (or region if null)
   e. \`generate_and_upload_image\` — stylized image using the returned brewery_id
   f. \`insert_brewery_hours\` — from the hours in get_place_details

**Instagram handle:** if the website contains \`instagram.com/X\`, use handle X. Otherwise derive from the brewery name: lowercase, remove spaces and special characters (e.g. "Great Divide Brewing" → "greatdividebrewing").

**Location label:** use the neighborhood returned by \`get_neighborhood\` (e.g. "RiNo", "LoDo", "Five Points", "Capitol Hill"). If null, reason about the address to pick the right Denver neighborhood, or fall back to "${REGION}".

**Stop** once you've successfully added ${LIMIT} new breweries or exhausted all results.

Report progress concisely as you go — one line per brewery added.`,
    },
  ]

  let addedCount = 0

  while (true) {
    const response = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 4096,
      tools: TOOLS,
      messages,
    })

    messages.push({ role: 'assistant', content: response.content })

    for (const block of response.content) {
      if (block.type === 'text' && block.text.trim()) {
        console.log(block.text)
      }
    }

    if (response.stop_reason === 'end_turn') break

    const toolResults: ToolResult[] = []

    for (const block of response.content) {
      if (block.type !== 'tool_use') continue
      const { id, name, input } = block as Anthropic.ToolUseBlock
      let result: unknown

      try {
        process.stdout.write(`  → ${name} `)

        switch (name) {
          case 'search_breweries': {
            const inp = input as { region: string; page_token?: string }
            result = await implSearchBreweries(inp.region, inp.page_token)
            const sr = result as Awaited<ReturnType<typeof implSearchBreweries>>
            console.log(`(${sr.results.length} results${sr.next_page_token ? ', more available' : ''})`)
            break
          }
          case 'get_place_details': {
            const inp = input as { place_id: string }
            result = await implGetPlaceDetails(inp.place_id)
            console.log(`(${(result as PlaceDetails).name})`)
            break
          }
          case 'get_neighborhood': {
            const inp = input as { lat: number; lng: number }
            result = await implGetNeighborhood(inp.lat, inp.lng)
            console.log(`(${(result as string | null) ?? 'not found'})`)
            break
          }
          case 'check_brewery_exists': {
            const inp = input as { name: string }
            result = await implCheckBreweryExists(inp.name)
            console.log(`(${result ? 'already exists — skip' : 'new'})`)
            break
          }
          case 'insert_brewery': {
            const inp = input as Parameters<typeof implInsertBrewery>[0]
            const breweryId = await implInsertBrewery(inp)
            addedCount++
            result = { brewery_id: breweryId }
            console.log(`✅ [${addedCount}/${LIMIT}] ${inp.name} — ${inp.location}`)
            break
          }
          case 'generate_and_upload_image': {
            const inp = input as {
              brewery_id: string
              brewery_name: string
              neighborhood: string
              region: string
            }
            process.stdout.write('(generating…) ')
            const url = await implGenerateAndUploadImage(
              inp.brewery_id,
              inp.brewery_name,
              inp.neighborhood,
              inp.region,
            )
            result = { image_url: url ?? null }
            console.log(url ? '🎨 uploaded' : '⚠️  failed (brewery saved without image)')
            break
          }
          case 'insert_brewery_hours': {
            const { brewery_id, ...hours } = input as { brewery_id: string } & Record<string, string | null>
            await implInsertBreweryHours(brewery_id, hours)
            result = { ok: true }
            console.log('(hours saved)')
            break
          }
          default:
            result = { error: `Unknown tool: ${name}` }
            console.log('(unknown tool)')
        }
      } catch (err) {
        result = { error: String(err) }
        console.error('\n  ❌', err)
      }

      toolResults.push({
        type: 'tool_result',
        tool_use_id: id,
        content: JSON.stringify(result),
      })
    }

    if (toolResults.length > 0) {
      messages.push({ role: 'user', content: toolResults })
    }

    if (addedCount >= LIMIT) {
      console.log(`\n✅ Reached limit of ${LIMIT}. Stopping.`)
      break
    }
  }

  console.log(`\n🏁 Done. Added ${addedCount} new breweries to the ${REGION} region.`)
}

runAgent().catch(err => { console.error('\n❌ Fatal error:', err); process.exit(1) })
