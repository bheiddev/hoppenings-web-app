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
export const CITY_CONFIG: Record<string, { name: string }> = {
  // Colorado
  'colorado-springs': { name: 'Colorado Springs' },
  'fort-collins': { name: 'Fort Collins' },
  'boulder-longmont': { name: 'Boulder & Longmont' },
  denver: { name: 'Denver' },
  'castle-rock': { name: 'Castle Rock' },
  // Pacific Northwest
  'portland-or': { name: 'Portland, OR' },
  seattle: { name: 'Seattle' },
  'bend-or': { name: 'Bend, OR' },
  // California
  'san-diego': { name: 'San Diego' },
  // Mountain West
  'salt-lake-city': { name: 'Salt Lake City' },
  boise: { name: 'Boise' },
  albuquerque: { name: 'Albuquerque' },
  phoenix: { name: 'Phoenix' },
  tucson: { name: 'Tucson' },
  // Southeast
  asheville: { name: 'Asheville' },
  richmond: { name: 'Richmond' },
  charlotte: { name: 'Charlotte' },
  raleigh: { name: 'Raleigh' },
  nashville: { name: 'Nashville' },
  tampa: { name: 'Tampa' },
  // Mid-Atlantic & Northeast
  philadelphia: { name: 'Philadelphia' },
  'baltimore-md': { name: 'Baltimore, MD' },
  boston: { name: 'Boston' },
  'burlington-vt': { name: 'Burlington, VT' },
  'mystic-ct': { name: 'Mystic, CT' },
  // Midwest
  chicago: { name: 'Chicago' },
  minneapolis: { name: 'Minneapolis' },
  milwaukee: { name: 'Milwaukee' },
  cleveland: { name: 'Cleveland' },
  columbus: { name: 'Columbus' },
  madison: { name: 'Madison' },
  'grand-rapids': { name: 'Grand Rapids' },
  kalamazoo: { name: 'Kalamazoo' },
  cincinnati: { name: 'Cincinnati' },
  // South & Central
  austin: { name: 'Austin' },
  pittsburgh: { name: 'Pittsburgh' },
  'lehigh-valley': { name: 'Lehigh Valley' },
  'kansas-city': { name: 'Kansas City' },
}

/** Keep familiar cities first on home / carousels; newer regions follow alphabetically. */
export const REGION_LINK_ORDER: string[] = [
  // Colorado
  'colorado-springs',
  'fort-collins',
  'boulder-longmont',
  'denver',
  'castle-rock',
  // Pacific Northwest
  'portland-or',
  'seattle',
  'bend-or',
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
  'baltimore-md',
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
