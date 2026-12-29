/**
 * Shared brewery agent logic — used by the CLI script and the /api/brewery-agent route.
 * Server-only: never import this in client components.
 */

import Anthropic from '@anthropic-ai/sdk'
import OpenAI, { toFile } from 'openai'
import sharp from 'sharp'
import { createClient, SupabaseClient } from '@supabase/supabase-js'

// ── Event types streamed back to the caller ───────────────────────────────────

export type AgentLogEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' | 'accent' }
  | { type: 'brewery_added'; name: string; location: string; count: number; limit: number }
  | { type: 'done'; added: number; region: string; names: string[] }
  | { type: 'error'; message: string }

export interface AgentConfig {
  anthropicApiKey: string
  googlePlacesApiKey: string
  openaiApiKey: string
  supabaseUrl: string
  supabaseServiceKey: string
  region: string
  limit: number
  /** When provided, skip search and process only these Google Place IDs. */
  placeIds?: string[]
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
      textQuery: `microbrewery craft beer brewery in ${region}`,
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

async function implCheckBreweryExists(
  name: string,
  supabase: SupabaseClient,
): Promise<{ already_exists: boolean; similar_breweries: string[] }> {
  // Search by the first word to catch partial matches, e.g. "Cerebral Brewing"
  // finds "Cerebral Brewing - Congress Park" that's already in the database.
  const firstWord = name.split(/[\s\-,]+/)[0]
  const { data } = await supabase
    .from('breweries')
    .select('name, location, Region')
    .ilike('name', `%${firstWord}%`)
    .limit(10)
  const matches = (data ?? []).map(r => {
    const loc = r.location ? ` — ${r.location as string}` : ''
    const region = r.Region ? ` [${r.Region as string}]` : ''
    return `${r.name as string}${loc}${region}`
  })
  return { already_exists: matches.length > 0, similar_breweries: matches }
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
    website: string | null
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
    instagram: (params.instagram === 'null' || params.instagram === '') ? null : params.instagram,
    website: (params.website === 'null' || params.website === '') ? null : params.website,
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


function buildImagePrompt(breweryName: string, neighborhood: string, region: string): string {
  return (
    `Redraw this photo as a bold flat graphic illustration — like a vintage screen print or retro travel poster. ` +
    `Preserve the building's exact architecture, proportions, layout, and any visible signage so the location is clearly recognizable. ` +
    `Simplify details into clean flat color-blocked shapes with strong graphic edges. ` +
    `Reduce the scene to 4–5 colors; deepen and saturate the palette while keeping it grounded in the original photo's tones. ` +
    `People and foliage become bold simplified silhouettes. Sky becomes a solid or two-tone flat field. ` +
    `Keep the same perspective and composition as the photo. ` +
    `No soft brushwork, no watercolor texture, no painterly strokes. ` +
    `Do not add fictional elements or replace any part of the scene with generic brewery imagery.`
  )
}

/**
 * Ask Claude Vision to pick the best photo and describe it.
 * Returns the 0-based index and a 2-3 sentence visual description of the
 * building's architecture, colors, and notable features — used to ground
 * the image generation prompt since images.edit() is not supported.
 */
function detectMediaType(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' {
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png'
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg'
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return 'image/webp'
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif'
  return 'image/jpeg'
}

async function selectAndDescribeBestPhoto(
  buffers: Buffer[],
  breweryName: string,
  anthropic: Anthropic,
  onLog?: (text: string) => void,
): Promise<{ idx: number; description: string }> {
  // Cap at 5 photos — sending 10 full-size images in one request overflows the API payload
  // and causes Claude to return empty content (silent failure → always picks photo 1).
  const candidates = buffers.slice(0, 5)

  // Interleave "Photo N:" labels so Claude knows exactly which image maps to which number
  const labeledContent: Anthropic.ContentBlockParam[] = []
  for (let i = 0; i < candidates.length; i++) {
    labeledContent.push({ type: 'text', text: `Photo ${i + 1}:` })
    labeledContent.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: detectMediaType(candidates[i]),
        data: candidates[i].toString('base64'),
      },
    })
  }

  try {
    const response = await anthropic.messages.create({
      model: 'claude-haiku-5-5',
      max_tokens: 400,
      messages: [{
        role: 'user',
        content: [
          ...labeledContent,
          {
            type: 'text',
            text: `The ${candidates.length} images above are labeled Photo 1 through Photo ${candidates.length} — Google Places photos for "${breweryName}".\n\n` +
              `Pick the single most visually compelling photo using this priority order:\n` +
              `1. BEST: Exterior shot showing the full building facade — especially if it has interesting architecture, signage, murals, or character.\n` +
              `2. GREAT: Interior bar shot showing the taproom, taps, bar counter, or the overall vibe of the space.\n` +
              `3. OK: Any other interior shot that clearly shows the space (seating area, decor, atmosphere).\n` +
              `4. REJECT: food close-ups, beer glasses only, food trucks, delivery vehicles, logo/sign close-ups, menus, parking lots, generic outdoor patios with no building visible.\n\n` +
              `Prefer a photo that makes someone want to visit — good lighting, interesting composition, clearly shows what kind of place this is.\n\n` +
              `Reply in this exact format:\nPHOTO: [number]\nDESCRIPTION: [2-3 sentences describing the building's architecture, materials, colors, signage, and any distinctive visual features]`,
          },
        ],
      }],
    })
    const text = response.content[0]?.type === 'text' ? response.content[0].text.trim() : ''
    onLog?.(`  Claude response: ${text.slice(0, 120)}`)
    const photoMatch = text.match(/PHOTO:\s*(\d+)/i)
    const descMatch = text.match(/DESCRIPTION:\s*([\s\S]+)/i)
    const idx = photoMatch ? Math.max(0, parseInt(photoMatch[1], 10) - 1) : 0
    const description = descMatch ? descMatch[1].trim() : ''
    return { idx: idx < candidates.length ? idx : 0, description }
  } catch (err) {
    onLog?.(`  photo selection failed: ${String(err)}`)
    return { idx: 0, description: '' }
  }
}


/**
 * Download up to `count` Google Places photos as raw buffers.
 * Returns them in order so the caller can run a selection step before
 * deciding which one to send to the image model.
 */
async function fetchPlacePhotoBuffers(
  placeId: string,
  googleKey: string,
  count = 6,
): Promise<Buffer[]> {
  const detailRes = await fetch(`https://places.googleapis.com/v1/places/${placeId}`, {
    headers: { 'X-Goog-Api-Key': googleKey, 'X-Goog-FieldMask': 'photos' },
  })
  if (!detailRes.ok) return []

  const detail = (await detailRes.json()) as { photos?: Array<{ name: string }> }
  const photoNames = (detail.photos ?? []).slice(0, count).map(p => p.name)

  const buffers: Buffer[] = []
  for (const photoName of photoNames) {
    try {
      const photoRes = await fetch(
        `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=1024&key=${googleKey}`,
        { redirect: 'follow' },
      )
      if (!photoRes.ok) continue
      buffers.push(Buffer.from(await photoRes.arrayBuffer()))
    } catch { /* skip */ }
  }
  return buffers
}

async function implGenerateAndUploadImage(
  breweryId: string,
  breweryName: string,
  neighborhood: string,
  region: string,
  placeId: string | null,
  googleKey: string,
  openai: OpenAI,
  anthropic: Anthropic,
  supabase: SupabaseClient,
  dryRun: boolean,
  onLog: (text: string) => void,
): Promise<string | null> {
  if (dryRun) return null
  if (!openai.apiKey) {
    throw new Error('OPENAI_API_KEY is not set — add it to Vercel env vars to enable image generation')
  }

  // 1. Fetch up to 10 photos from Google Places
  // 2. Claude Vision picks the best one (rejects food trucks, logos, menus)
  // 3. Pass that single photo to images.edit() so the illustration is grounded in the real building
  let selectedFile: Awaited<ReturnType<typeof toFile>> | null = null

  if (placeId) {
    const buffers = await fetchPlacePhotoBuffers(placeId, googleKey, 10)
    onLog(`  fetched ${buffers.length} photo(s) from Google Places`)

    if (buffers.length > 0) {
      const { idx } = await selectAndDescribeBestPhoto(buffers, breweryName, anthropic, onLog)
      onLog(`  Claude selected photo ${idx + 1} of ${buffers.length}`)

      // Upload selected photo to debug/ for inspection
      const safeName = breweryName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()
      const debugPath = `debug/${safeName}-selected.jpg`
      const { error: upErr } = await supabase.storage
        .from('brewery-images')
        .upload(debugPath, buffers[idx], { contentType: 'image/jpeg', upsert: true })
      if (!upErr) {
        const { data: signed } = await supabase.storage
          .from('brewery-images')
          .createSignedUrl(debugPath, 60 * 60 * 24)
        onLog(`  selected photo: ${signed?.signedUrl ?? '(signed URL failed)'}`)
      }

      selectedFile = await toFile(buffers[idx], 'brewery.jpg', { type: 'image/jpeg' })
    }
  }

  const prompt = buildImagePrompt(breweryName, neighborhood, region)
  onLog(`  prompt: ${prompt}`)

  let gen: { data?: Array<{ b64_json?: string | null; url?: string | null }> }

  const t0 = Date.now()
  try {
    if (selectedFile) {
      onLog(`  calling images.edit (gpt-image-2.6-flare)…`)
      gen = await openai.images.edit({
        model: 'gpt-image-2.6-flare' as 'dall-e-3',
        prompt,
        image: selectedFile as never,
        n: 1,
        size: '1024x1024' as never,
      })
      onLog(`  images.edit completed in ${Date.now() - t0}ms`)
    } else {
      onLog(`  no photo available — calling images.generate (gpt-image-2.6-flare)…`)
      gen = await openai.images.generate({
        model: 'gpt-image-2.6-flare' as 'dall-e-3',
        prompt,
        size: '1024x1024' as never,
        n: 1,
      })
      onLog(`  images.generate completed in ${Date.now() - t0}ms`)
    }
  } catch (err) {
    const elapsed = Date.now() - t0
    if (err && typeof err === 'object') {
      const e = err as Record<string, unknown>
      onLog(`  OpenAI error after ${elapsed}ms — type: ${(err as { constructor: { name: string } }).constructor.name}`)
      if ('status' in e) onLog(`  HTTP status: ${e['status']}`)
      if ('message' in e) onLog(`  message: ${e['message']}`)
      if ('code' in e) onLog(`  code: ${e['code']}`)
    }
    throw err
  }

  // gpt-image models return base64 (b64_json), not a URL.
  const b64 = gen.data?.[0]?.b64_json
  const tempUrl = gen.data?.[0]?.url
  if (!b64 && !tempUrl) return null

  const rawBuffer = b64
    ? Buffer.from(b64, 'base64')
    : Buffer.from(await (await fetch(tempUrl!)).arrayBuffer())

  const imgBuffer = await sharp(rawBuffer).webp({ quality: 90 }).toBuffer()

  const path = `${breweryId}/brewery-${Date.now()}.webp`
  const { error: upErr } = await supabase.storage
    .from('brewery-images')
    .upload(path, imgBuffer, { contentType: 'image/webp', upsert: true })
  if (upErr) return null

  const { data: signed } = await supabase.storage
    .from('brewery-images')
    .createSignedUrl(path, 60 * 60 * 24 * 365)
  if (!signed?.signedUrl) return null

  await supabase.from('breweries').update({ image_url: signed.signedUrl }).eq('id', breweryId)

  return signed.signedUrl
}

type FetchPageResult = {
  url: string
  instagram_handles: string[]   // handles extracted from instagram.com/… links
  page_text: string             // first 3 000 chars of visible text (links + meta)
}

/**
 * Fetch a public URL and return any Instagram handles found in the HTML
 * plus a short text preview. Used to crawl brewery websites for social links.
 */
async function implFetchPage(url: string): Promise<FetchPageResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  let res: Response
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' },
      redirect: 'follow',
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) throw new Error(`fetch_page HTTP ${res.status} for ${url}`)

  const html = await res.text()

  // Extract all instagram.com/HANDLE occurrences (ignore /p/ posts, /reel/, etc.)
  const igMatches = [...html.matchAll(/instagram\.com\/([A-Za-z0-9_.]{1,30})\b/g)]
  const handles = [
    ...new Set(
      igMatches
        .map(m => m[1])
        .filter(h => !['p', 'reel', 'stories', 'explore', 'accounts', 'shoppingbag'].includes(h)),
    ),
  ]

  // Strip tags and compress whitespace for a readable text preview
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 3000)

  return { url, instagram_handles: handles, page_text: text }
}

async function implInsertBreweryHours(
  breweryId: string,
  hours: Record<string, string | null>,
  supabase: SupabaseClient,
  dryRun: boolean,
): Promise<void> {
  if (dryRun) return
  // Strip any keys whose value is the literal string "null" — Claude Haiku
  // sometimes passes "null" as a string instead of omitting the key, which
  // causes a Postgres time parse error.
  const cleaned: Record<string, string | null> = {}
  for (const [k, v] of Object.entries(hours)) {
    cleaned[k] = (v === 'null' || v === '') ? null : v
  }
  const { error } = await supabase
    .from('brewery_hours')
    .insert({ brewery_id: breweryId, ...cleaned })
  if (error) throw new Error(`insert_brewery_hours: ${error.message}`)
}

// ── Claude tool schemas ───────────────────────────────────────────────────────

function buildTools(region: string): Anthropic.Tool[] {
  return [
    {
      name: 'search_breweries',
      description:
        'Search Google Places for craft breweries by location. ' +
        'Returns up to 20 results per page, filters out CLOSED_PERMANENTLY listings. ' +
        'Use next_page_token for additional pages. ' +
        'Pass any location string — city, suburb, or neighborhood — e.g. "Denver", "Aurora Colorado", "Highlands Ranch Colorado", "Golden Colorado".',
      input_schema: {
        type: 'object' as const,
        properties: {
          region: { type: 'string', description: 'Location to search, e.g. "Denver" or "Aurora Colorado"' },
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
      description:
        'Searches the Hoppenings database for breweries with a similar name. ' +
        'Returns already_exists (bool) and similar_breweries (list of "name — location [Region]" strings). ' +
        'Searches by the first word of the name so "Cerebral Brewing" will find ' +
        '"Cerebral Brewing - Congress Park". IMPORTANT: check the [Region] tag on each result — ' +
        'a brewery with the same name in a different region or state is NOT a duplicate. ' +
        'Only skip if the name AND region clearly match the brewery you are about to add.',
      input_schema: {
        type: 'object' as const,
        properties: {
          name: { type: 'string', description: 'Brewery name to search for' },
        },
        required: ['name'],
      },
    },
    {
      name: 'fetch_page',
      description:
        'Fetch a public URL (brewery website, contact page, etc.) and return any ' +
        'Instagram handles found in the page HTML plus a text preview. ' +
        'Use this to crawl the brewery website for their Instagram handle ' +
        'when get_place_details returns a website URL. ' +
        'Also try fetching /contact or /about subpages if the homepage has no Instagram link.',
      input_schema: {
        type: 'object' as const,
        properties: {
          url: { type: 'string', description: 'Full URL to fetch, e.g. https://comradebrewing.com' },
        },
        required: ['url'],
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
          latitude: { type: 'number', description: 'Decimal latitude from get_place_details (the lat field)' },
          longitude: { type: 'number', description: 'Decimal longitude from get_place_details (the lng field)' },
          instagram: {
            type: 'string',
            description:
              'Handle without @ (e.g. "greatdividebrewing"). ' +
              'Set from fetch_page results. ONLY use handles found by actually crawling the ' +
              'brewery website — do NOT guess or derive from the brewery name. ' +
              'Use null if fetch_page found no instagram.com links.',
          },
          website: {
            type: 'string',
            description:
              'Full website URL from get_place_details (e.g. "https://comradebrewing.com"). ' +
              'Use the websiteUri returned by get_place_details directly. Use null if none.',
          },
        },
        required: ['name', 'address', 'phone', 'region', 'location', 'latitude', 'longitude'],
      },
    },
    {
      name: 'generate_and_upload_image',
      description:
        'REQUIRED after every insert_brewery call. ' +
        'Fetches real photos of the brewery from Google Places, uses them as source material ' +
        'to generate a unique stylized illustration, uploads it to Supabase storage, ' +
        'and updates the brewery row with the signed URL. ' +
        'You MUST call this for every brewery added — do not skip it or move to insert_brewery_hours ' +
        'until this call completes (success or error).',
      input_schema: {
        type: 'object' as const,
        properties: {
          brewery_id: { type: 'string', description: 'UUID returned by insert_brewery' },
          brewery_name: { type: 'string' },
          neighborhood: { type: 'string', description: 'Neighborhood for the image prompt' },
          region: { type: 'string' },
          place_id: { type: 'string', description: 'Google Places place_id — used to fetch real photos of this brewery as source material' },
        },
        required: ['brewery_id', 'brewery_name', 'neighborhood', 'region', 'place_id'],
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
  const { region, limit, placeIds, dryRun = false, onEvent } = config

  const log = (text: string, level: AgentLogEvent & { type: 'text' } extends { level?: infer L } ? L : never = 'normal') =>
    onEvent({ type: 'text', text, level })

  const anthropicClient = new Anthropic({ apiKey: config.anthropicApiKey })
  const openaiClient = new OpenAI({ apiKey: config.openaiApiKey, timeout: 240_000 })
  const supabaseClient = createClient(config.supabaseUrl, config.supabaseServiceKey)

  const TOOLS = buildTools(region)

  const sharedRules = `**Brewery definition — STRICT:** Only add establishments that BREW their own beer on-premises and serve it.

**SKIP these (they do not qualify):**
- Beer gardens, rooftop bars, or beer halls that serve other breweries' beer
- Multi-tap bars or bottle shops
- Restaurants or bars that happen to serve craft beer
- Rotating taprooms that feature guest breweries (no on-site production)
- Anything with "beer garden", "tap room" (of a non-brewing bar), or "bar & grill" in the name that doesn't brew

**Per-brewery workflow — follow every step in order:**
1. \`check_brewery_exists\` — if similar_breweries contains a clearly matching entry, skip it
2. Evaluate the name from \`get_place_details\` — if it's a bar/garden/non-brewery, skip it
3. \`get_neighborhood\` — from the lat/lng returned by \`get_place_details\`
4. **Instagram:** if \`get_place_details\` returned a website URL, call \`fetch_page\` on that URL. If the homepage has no handles, also try /contact or /about. Use the first handle found; set null if none found anywhere.
5. \`insert_brewery\` — region="${region}", location=neighborhood (fall back to "${region}" if null), instagram from step 4, website from \`get_place_details\` (websiteUri field)
6. **REQUIRED — do not skip:** \`generate_and_upload_image\` immediately after insert_brewery. Pass brewery_id, brewery_name, neighborhood, region, and the place_id from the search results so real photos of the brewery can be used as source material. Even if it errors, continue to the next step.
7. \`insert_brewery_hours\` — from hours in \`get_place_details\`

**Location label:** use the neighborhood (e.g. "RiNo", "LoDo", "Five Points"). If get_neighborhood returns null, infer from the address.`

  const userMessage = placeIds && placeIds.length > 0
    ? `You are adding new breweries to the Hoppenings app for the **${region}** region.

You have been given a pre-compiled list of ${placeIds.length} Google Place IDs to process. Do NOT call \`search_breweries\`. Instead, work through each Place ID in this list:

${placeIds.map((id, i) => `${i + 1}. ${id}`).join('\n')}

For each Place ID, start with \`get_place_details\` (using that place_id) then follow the per-brewery workflow below.

${sharedRules}

Stop after adding ${limit} new breweries or when all Place IDs have been processed.`
    : `You are adding new breweries to the Hoppenings app for the **${region}** region (this includes the full metro area, not just the city limits).

**Search strategy — follow in order:**
1. Search \`${region}\` and paginate through all pages
2. If all results are already in the database or exhausted and you still haven't reached the limit, use your knowledge of the ${region} metro area to identify suburbs and neighborhoods, then search each one separately. Examples for a city like Denver: "Highlands Ranch Colorado", "Aurora Colorado", "Golden Colorado", "Lakewood Colorado", "Arvada Colorado", "Westminster Colorado", "Englewood Colorado", "Littleton Colorado", "Broomfield Colorado". Adapt the list based on the actual metro area.
3. Keep searching new sub-areas until you reach the limit or have exhausted reasonable options.

For each OPERATIONAL result found, follow the per-brewery workflow below.

${sharedRules}

Stop after adding ${limit} new breweries or when all reasonable search areas are exhausted.`

  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: userMessage },
  ]

  if (placeIds && placeIds.length > 0) {
    log(`Processing ${placeIds.length} Place IDs (skipping search)`, 'accent')
  }

  let addedCount = 0
  const addedNames: string[] = []
  let turnCount = 0
  const MAX_TURNS = 120  // safety ceiling — prevents runaway loops

  while (turnCount++ < MAX_TURNS) {
    const response = await anthropicClient.messages.create({
      model: 'claude-haiku-5-5',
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
            const pd = result as PlaceDetails
            const websiteNote = pd.website ? `  website: ${pd.website}` : '  no website found'
            log(`  ${pd.name}`, 'muted')
            log(websiteNote, 'muted')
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
            const ce = result as Awaited<ReturnType<typeof implCheckBreweryExists>>
            if (ce.already_exists) {
              log(`  ⚠ similar brewery found — ${ce.similar_breweries.join('; ')}`, 'error')
            } else {
              log('  new brewery — not in database', 'muted')
            }
            break
          }
          case 'fetch_page': {
            const inp = input as { url: string }
            result = await implFetchPage(inp.url)
            const fp = result as FetchPageResult
            if (fp.instagram_handles.length > 0) {
              log(`  instagram found: ${fp.instagram_handles.map(h => `@${h}`).join(', ')}`, 'accent')
            } else {
              log('  no instagram links found on page', 'muted')
            }
            break
          }
          case 'insert_brewery': {
            if (addedCount >= limit) {
              result = { error: `Limit of ${limit} already reached. Do NOT insert more breweries. Call generate_and_upload_image and insert_brewery_hours for any breweries you just inserted, then stop.` }
              log(`  insert blocked — limit already reached`, 'error')
              break
            }
            const inp = input as Parameters<typeof implInsertBrewery>[0]
            const breweryId = await implInsertBrewery(inp, supabaseClient, dryRun)
            addedCount++
            addedNames.push(inp.name)
            result = { brewery_id: breweryId, limit_remaining: limit - addedCount }
            onEvent({ type: 'brewery_added', name: inp.name, location: inp.location, count: addedCount, limit })
            log(
              inp.instagram ? `  instagram: @${inp.instagram}` : '  instagram: not found (left blank)',
              inp.instagram ? 'accent' : 'muted',
            )
            break
          }
          case 'generate_and_upload_image': {
            const inp = input as { brewery_id: string; brewery_name: string; neighborhood: string; region: string; place_id?: string }
            log(`  selecting best photo + generating image…`, 'muted')
            try {
              const imageUrl = await implGenerateAndUploadImage(
                inp.brewery_id, inp.brewery_name, inp.neighborhood, inp.region,
                inp.place_id ?? null, config.googlePlacesApiKey,
                openaiClient, anthropicClient, supabaseClient, dryRun,
                (text) => log(text, 'muted'),
              )
              result = { image_url: imageUrl, skipped: false }
              log(`  image ${imageUrl ? 'generated & uploaded ✓' : 'upload failed — brewery saved without image'}`, imageUrl ? 'accent' : 'error')
            } catch (imgErr) {
              // Image generation is non-blocking — brewery row is already saved.
              // Log clearly and continue; image can be uploaded manually via edit modal.
              const msg = String(imgErr)
              result = { image_url: null, skipped: true, error: msg }
              log(`  image skipped: ${msg}`, 'error')
              log('  brewery saved without image — upload manually via edit modal', 'muted')
            }
            break
          }
          case 'insert_brewery_hours': {
            const { brewery_id, ...hours } = input as { brewery_id: string } & Record<string, string | null>
            await implInsertBreweryHours(brewery_id, hours, supabaseClient, dryRun)
            result = { ok: true }
            const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
            const daysWithHours = days.filter(d => hours[`${d}_open`])
            const closedDays = days.filter(d => !hours[`${d}_open`])
            log(
              `  hours saved: ${daysWithHours.length} day(s) open` +
              (closedDays.length ? ` (closed: ${closedDays.join(', ')})` : ''),
              'muted',
            )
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
  }

  onEvent({ type: 'done', added: addedCount, region, names: addedNames })
  return addedCount
}
