import { BeerRelease } from '@/types/supabase'
import { EventWithSlug } from '@/lib/events'
import { BreweryWithSlug } from '@/lib/breweries'
import {
  bucketForRegion,
  findRegionBucketBySlug,
  getRegionBucketsFromBreweries,
  regionSlugFromBucket,
  UNASSIGNED_REGION_KEY,
  type RegionBucket,
} from '@/lib/breweriesEventsRegions'

/** Region URL slug (e.g. `denver`, `castle-rock`) — same scheme as admin. */
export type CitySlug = string

export type ActivitySlug = 'trivia-nights' | 'run-clubs' | 'bingo' | 'live-music'

/**
 * Optional pretty names for familiar region slugs.
 * Source of truth for which regions exist is brewery.Region (admin buckets).
 */
export const CITY_CONFIG: Record<string, { name: string; lat?: number; lng?: number; timezone?: string }> = {
  // Colorado
  'colorado-springs': { name: 'Colorado Springs, CO', lat: 38.834, lng: -104.821, timezone: 'America/Denver' },
  'fort-collins': { name: 'Fort Collins, CO', lat: 40.585, lng: -105.084, timezone: 'America/Denver' },
  boulder: { name: 'Boulder, CO', lat: 40.015, lng: -105.271, timezone: 'America/Denver' },
  denver: { name: 'Denver, CO', lat: 39.739, lng: -104.990, timezone: 'America/Denver' },
  'castle-rock': { name: 'Castle Rock, CO', lat: 39.372, lng: -104.856, timezone: 'America/Denver' },
  loveland: { name: 'Loveland, CO', lat: 40.398, lng: -105.075, timezone: 'America/Denver' },
  greeley: { name: 'Greeley, CO', lat: 40.423, lng: -104.710, timezone: 'America/Denver' },
  longmont: { name: 'Longmont, CO', lat: 40.167, lng: -105.100, timezone: 'America/Denver' },
  golden: { name: 'Golden, CO', lat: 39.755, lng: -105.221, timezone: 'America/Denver' },
  pueblo: { name: 'Pueblo, CO', lat: 38.254, lng: -104.610, timezone: 'America/Denver' },
  'summit-county': { name: 'Summit County, CO', lat: 39.580, lng: -106.060, timezone: 'America/Denver' },
  vail: { name: 'Vail, CO', lat: 39.640, lng: -106.370, timezone: 'America/Denver' },
  aspen: { name: 'Aspen, CO', lat: 39.190, lng: -106.820, timezone: 'America/Denver' },
  'steamboat-springs': { name: 'Steamboat Springs, CO', lat: 40.485, lng: -106.830, timezone: 'America/Denver' },
  'salida-poncha-springs': { name: 'Salida, CO', lat: 38.535, lng: -106.000, timezone: 'America/Denver' },
  'grand-junction': { name: 'Grand Junction, CO', lat: 39.064, lng: -108.550, timezone: 'America/Denver' },
  palisade: { name: 'Palisade, CO', lat: 39.110, lng: -108.350, timezone: 'America/Denver' },
  durango: { name: 'Durango, CO', lat: 37.275, lng: -107.880, timezone: 'America/Denver' },
  // Pacific Northwest
  portland: { name: 'Portland, OR', lat: 45.505, lng: -122.675, timezone: 'America/Los_Angeles' },
  seattle: { name: 'Seattle, WA', lat: 47.606, lng: -122.332, timezone: 'America/Los_Angeles' },
  bend: { name: 'Bend, OR', lat: 44.058, lng: -121.315, timezone: 'America/Los_Angeles' },
  // California
  'san-diego': { name: 'San Diego, CA', lat: 32.716, lng: -117.161, timezone: 'America/Los_Angeles' },
  // Mountain West
  'salt-lake-city': { name: 'Salt Lake City, UT', lat: 40.761, lng: -111.891, timezone: 'America/Denver' },
  boise: { name: 'Boise, ID', lat: 43.615, lng: -116.202, timezone: 'America/Denver' },
  albuquerque: { name: 'Albuquerque, NM', lat: 35.084, lng: -106.650, timezone: 'America/Denver' },
  phoenix: { name: 'Phoenix, AZ', lat: 33.448, lng: -112.074, timezone: 'America/Phoenix' },
  tucson: { name: 'Tucson, AZ', lat: 32.223, lng: -110.975, timezone: 'America/Phoenix' },
  // Southeast
  asheville: { name: 'Asheville, NC', lat: 35.595, lng: -82.552, timezone: 'America/New_York' },
  richmond: { name: 'Richmond, VA', lat: 37.541, lng: -77.436, timezone: 'America/New_York' },
  charlotte: { name: 'Charlotte, NC', lat: 35.227, lng: -80.843, timezone: 'America/New_York' },
  raleigh: { name: 'Raleigh, NC', lat: 35.780, lng: -78.638, timezone: 'America/New_York' },
  nashville: { name: 'Nashville, TN', lat: 36.163, lng: -86.782, timezone: 'America/Chicago' },
  tampa: { name: 'Tampa, FL', lat: 27.951, lng: -82.457, timezone: 'America/New_York' },
  // Mid-Atlantic & Northeast
  philadelphia: { name: 'Philadelphia, PA', lat: 39.953, lng: -75.165, timezone: 'America/New_York' },
  baltimore: { name: 'Baltimore, MD', lat: 39.290, lng: -76.612, timezone: 'America/New_York' },
  boston: { name: 'Boston, MA', lat: 42.360, lng: -71.059, timezone: 'America/New_York' },
  'burlington-vt': { name: 'Burlington, VT', lat: 44.476, lng: -73.212, timezone: 'America/New_York' },
  'mystic-ct': { name: 'Mystic, CT', lat: 41.354, lng: -71.967, timezone: 'America/New_York' },
  // Midwest
  chicago: { name: 'Chicago, IL', lat: 41.878, lng: -87.630, timezone: 'America/Chicago' },
  minneapolis: { name: 'Minneapolis, MN', lat: 44.978, lng: -93.265, timezone: 'America/Chicago' },
  milwaukee: { name: 'Milwaukee, WI', lat: 43.039, lng: -87.907, timezone: 'America/Chicago' },
  cleveland: { name: 'Cleveland, OH', lat: 41.499, lng: -81.694, timezone: 'America/New_York' },
  columbus: { name: 'Columbus, OH', lat: 39.961, lng: -82.999, timezone: 'America/New_York' },
  madison: { name: 'Madison, WI', lat: 43.073, lng: -89.401, timezone: 'America/Chicago' },
  'grand-rapids': { name: 'Grand Rapids, MI', lat: 42.963, lng: -85.668, timezone: 'America/Detroit' },
  kalamazoo: { name: 'Kalamazoo, MI', lat: 42.292, lng: -85.587, timezone: 'America/Detroit' },
  cincinnati: { name: 'Cincinnati, OH', lat: 39.103, lng: -84.512, timezone: 'America/New_York' },
  // South & Central
  austin: { name: 'Austin, TX', lat: 30.267, lng: -97.743, timezone: 'America/Chicago' },
  pittsburgh: { name: 'Pittsburgh, PA', lat: 40.441, lng: -79.996, timezone: 'America/New_York' },
  'lehigh-valley': { name: 'Lehigh Valley, PA', lat: 40.608, lng: -75.490, timezone: 'America/New_York' },
  'kansas-city': { name: 'Kansas City, MO', lat: 39.100, lng: -94.579, timezone: 'America/Chicago' },
}

/** Keep familiar cities first on home / carousels; newer regions follow alphabetically. */
export const REGION_LINK_ORDER: string[] = [
  // Colorado
  'colorado-springs',
  'fort-collins',
  'boulder',
  'denver',
  'castle-rock',
  'loveland',
  'greeley',
  'longmont',
  'golden',
  'pueblo',
  'summit-county',
  'vail',
  'aspen',
  'steamboat-springs',
  'salida-poncha-springs',
  'grand-junction',
  'palisade',
  'durango',
  // Pacific Northwest
  'portland',
  'seattle',
  'bend',
  // California
  'san-diego',
  // Mountain West
  'salt-lake-city',
  'boise',
  'albuquerque',
  'phoenix',
  'tucson',
  // Southeast
  'asheville',
  'richmond',
  'charlotte',
  'raleigh',
  'nashville',
  'tampa',
  // Mid-Atlantic & Northeast
  'philadelphia',
  'baltimore',
  'boston',
  'burlington-vt',
  'mystic-ct',
  // Midwest
  'chicago',
  'minneapolis',
  'milwaukee',
  'cleveland',
  'columbus',
  'madison',
  'grand-rapids',
  'kalamazoo',
  'cincinnati',
  // South & Central
  'austin',
  'pittsburgh',
  'lehigh-valley',
  'kansas-city',
]

export const ACTIVITY_CONFIG: Record<ActivitySlug, { label: string; keywords: string[] }> = {
  'trivia-nights': {
    label: 'Trivia Nights',
    keywords: ['trivia'],
  },
  'run-clubs': {
    label: 'Run Clubs',
    keywords: ['run club', 'running club', 'group run'],
  },
  bingo: {
    label: 'Bingo Nights',
    keywords: ['bingo'],
  },
  'live-music': {
    label: 'Live Music',
    keywords: ['live music', 'live band', 'acoustic', 'concert', 'performance'],
  },
}

function includesAny(haystack: string, needles: string[]): boolean {
  return needles.some((n) => haystack.includes(n))
}

/** Same slug as admin region tabs — derived only from brewery.Region. */
export function regionSlugFromRegionField(
  regionRaw: string | null | undefined
): string | null {
  const { normKey, displayLabel } = bucketForRegion(regionRaw ?? null)
  if (normKey === UNASSIGNED_REGION_KEY) return null
  return regionSlugFromBucket(normKey, displayLabel)
}

/**
 * Resolve a public /[city] slug to a Region bucket (excludes unassigned).
 * Matches admin `findRegionBucketBySlug` + content scoped by Region.
 */
export async function resolvePublicRegion(citySlug: string): Promise<RegionBucket | null> {
  const buckets = await getRegionBucketsFromBreweries()
  const bucket = findRegionBucketBySlug(citySlug, buckets)
  if (!bucket || bucket.normKey === UNASSIGNED_REGION_KEY) return null
  return bucket
}

export async function listPublicRegionBuckets(): Promise<RegionBucket[]> {
  const buckets = await getRegionBucketsFromBreweries()
  return buckets.filter((bucket) => bucket.normKey !== UNASSIGNED_REGION_KEY)
}

export function displayNameForRegionSlug(slug: string, fallbackLabel?: string): string {
  return CITY_CONFIG[slug]?.name ?? fallbackLabel ?? slug
}

export function sortRegionBucketsForDisplay(buckets: RegionBucket[]): RegionBucket[] {
  return [...buckets].sort((a, b) => {
    const ai = REGION_LINK_ORDER.indexOf(a.slug)
    const bi = REGION_LINK_ORDER.indexOf(b.slug)
    if (ai === -1 && bi === -1) return a.displayLabel.localeCompare(b.displayLabel)
    if (ai === -1) return 1
    if (bi === -1) return -1
    return ai - bi
  })
}

/**
 * Map brewery Region → public city slug (admin-compatible).
 * `locationRaw` is ignored for scoping — kept for call-site compatibility.
 */
export function inferCityFromRegionOrLocation(
  regionRaw: string | null | undefined,
  _locationRaw?: string | null | undefined
): CitySlug | null {
  return regionSlugFromRegionField(regionRaw)
}

/** Full region label for UI copy (e.g. "Colorado Springs"). */
export function getRegionDisplayName(
  regionRaw: string | null | undefined,
  locationRaw: string | null | undefined,
  fallback = 'Colorado'
): string {
  const { normKey, displayLabel } = bucketForRegion(regionRaw ?? null)
  if (normKey !== UNASSIGNED_REGION_KEY) {
    const slug = regionSlugFromBucket(normKey, displayLabel)
    return displayNameForRegionSlug(slug, displayLabel)
  }
  const fromLocation = (locationRaw || '').split(',')[0].trim()
  return fromLocation || fallback
}

/** Lower sort index = earlier in the Events Tonight carousel. Unknown regions sort last. */
export function getTonightCarouselCitySortOrder(
  regionRaw: string | null | undefined,
  _locationRaw?: string | null | undefined
): number {
  const city = regionSlugFromRegionField(regionRaw)
  if (!city) return REGION_LINK_ORDER.length
  const index = REGION_LINK_ORDER.indexOf(city)
  return index >= 0 ? index : REGION_LINK_ORDER.length
}

function breweryBelongsToCity(
  brewery: { Region?: string | null },
  city: CitySlug
): boolean {
  return regionSlugFromRegionField(brewery.Region) === city
}

export function filterBreweriesForCity(
  breweries: BreweryWithSlug[],
  city: CitySlug
): BreweryWithSlug[] {
  return breweries.filter((brewery) => breweryBelongsToCity(brewery, city))
}

/** Minimal event shape for city filtering (works with `Event` and `EventWithSlug`). */
export type EventLikeForCity = {
  breweries: { Region?: string | null; location?: string | null }
}

export function filterEventsForCity<T extends EventLikeForCity>(events: T[], city: CitySlug): T[] {
  return events.filter((event) => breweryBelongsToCity(event.breweries, city))
}

export function filterReleasesForCity<T extends BeerRelease>(releases: T[], city: CitySlug): T[] {
  return releases.filter((release) => breweryBelongsToCity(release.breweries, city))
}

export function filterEventsForActivity(
  events: EventWithSlug[],
  activity: ActivitySlug
): EventWithSlug[] {
  const config = ACTIVITY_CONFIG[activity]
  return events.filter((event) => {
    const text = `${event.title} ${event.description || ''}`.toLowerCase()
    return includesAny(text, config.keywords)
  })
}
