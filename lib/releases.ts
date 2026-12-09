import { supabase } from './supabase'
import { BeerRelease } from '@/types/supabase'
import { generateReleaseSlug, generateLegacyReleaseSlug } from './slug'
import {
  extractLegacyIdSuffix,
  idMatchesLegacySuffix,
  mapGetWithSlugAliases,
  slugIndexKeys,
} from './slugAliases'
import { getReleaseListDateBounds, isReleaseInIndexableWindow } from './contentExpiry'
import { ensureFreshBreweryImages, ensureFreshStorageUrl } from './storageUrls'

export interface BeerReleaseWithSlug extends BeerRelease {
  slug: string
  legacySlug: string
}

function buildReleaseSlugMap(releases: BeerReleaseWithSlug[]): Map<string, BeerReleaseWithSlug> {
  const map = new Map<string, BeerReleaseWithSlug>()
  for (const release of releases) {
    for (const key of slugIndexKeys(release.slug)) map.set(key, release)
    for (const key of slugIndexKeys(release.legacySlug)) map.set(key, release)
  }
  return map
}

function findReleaseBySlugOrSuffix(
  releases: BeerReleaseWithSlug[],
  slug: string
): BeerReleaseWithSlug | null {
  const map = buildReleaseSlugMap(releases)
  const hit = mapGetWithSlugAliases(map, slug)
  if (hit) return hit
  const suffix = extractLegacyIdSuffix(slug)
  if (!suffix) return null
  return releases.find((r) => idMatchesLegacySuffix(String(r.id), suffix)) ?? null
}

function memoizeListLoader<T>(load: () => Promise<T>, ttlMs: number): () => Promise<T> {
  let inflight: Promise<T> | null = null
  let cachedAt = 0
  return () => {
    const now = Date.now()
    const duringBuild = process.env.NEXT_PHASE === 'phase-production-build'
    if (inflight && (duringBuild || now - cachedAt < ttlMs)) return inflight
    cachedAt = now
    inflight = load().catch((error) => {
      inflight = null
      throw error
    })
    return inflight
  }
}

const loadAllReleasesWithSlugs = memoizeListLoader(async (): Promise<BeerReleaseWithSlug[]> => {
  try {
    // Same bounds as mobile useBeerReleasesService (Mountain calendar dates).
    const { fromYmd, toYmd } = getReleaseListDateBounds()

    const { data, error } = await supabase
      .from('beer_releases_base')
      .select(`
        id,
        created_at,
        beer_name,
        "ABV",
        "Type",
        description,
        brewery_id,
        brewery_id2,
        brewery_id3,
        release_date,
        breweries!beer_releases_brewery_id_fkey (
          id,
          name,
          location,
          Region,
          image_url
        )
      `)
      .not('release_date', 'is', null)
      .gte('release_date', fromYmd)
      .lte('release_date', toYmd)
      .order('release_date', { ascending: false })
      .limit(500)

    if (error) {
      console.error('Error fetching releases:', error)
      return []
    }

    if (!data) return []

    // Map to BeerRelease type
    const releases = data.map((release: any) => ({
      id: release.id,
      created_at: release.created_at,
      beer_name: release.beer_name,
      ABV: release.ABV,
      Type: release.Type,
      description: release.description,
      brewery_id: release.brewery_id,
      brewery_id2: release.brewery_id2,
      brewery_id3: release.brewery_id3,
      release_date: release.release_date,
      breweries: {
        id: release.breweries?.id || '',
        name: release.breweries?.name || 'Unknown Brewery',
        location: release.breweries?.location || null,
        Region: release.breweries?.Region || null,
        image_url: release.breweries?.image_url || null,
      }
    })) as BeerRelease[]

    // Generate slugs for each release
    const releasesWithSlugs: BeerReleaseWithSlug[] = releases.map((release) => {
      const slug = generateReleaseSlug(
        release.beer_name,
        release.Type,
        release.breweries.name,
        release.breweries.location || null,
        release.id
      )
      const legacySlug = generateLegacyReleaseSlug(
        release.beer_name,
        release.Type,
        release.breweries.name,
        release.breweries.location || null,
        release.id
      )

      return {
        ...release,
        slug,
        legacySlug,
      }
    })

    // Defense in depth — same window as the query / mobile.
    const inWindow = releasesWithSlugs.filter((release) =>
      isReleaseInIndexableWindow(release.release_date)
    )
    return Promise.all(
      inWindow.map(async (release) => ({
        ...release,
        breweries: {
          ...release.breweries,
          image_url: await ensureFreshStorageUrl(release.breweries.image_url),
        },
      }))
    )
  } catch (error) {
    console.error('Error fetching releases with slugs:', error)
    return []
  }
}, 60_000)

/**
 * Fetch all beer releases with brewery data and generate slugs
 * Used for static page generation
 */
export async function getAllReleasesWithSlugs(): Promise<BeerReleaseWithSlug[]> {
  return loadAllReleasesWithSlugs()
}

/**
 * Get a single release by slug (only within current 2-week window)
 */
export async function getReleaseBySlug(slug: string): Promise<BeerReleaseWithSlug | null> {
  const allReleases = await getAllReleasesWithSlugs()
  return findReleaseBySlugOrSuffix(allReleases, slug)
}

/**
 * Fetch all releases with slugs, no date filter. Used to detect expired (formerly indexed) URLs.
 */
async function getAllReleasesWithSlugsUnfiltered(): Promise<BeerReleaseWithSlug[]> {
  try {
    const pageSize = 1000
    const rows: any[] = []
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase
        .from('beer_releases_base')
        .select(`
          id,
          created_at,
          beer_name,
          "ABV",
          "Type",
          description,
          brewery_id,
          brewery_id2,
          brewery_id3,
          release_date,
          breweries!beer_releases_brewery_id_fkey (
            id,
            name,
            location,
            Region
          )
        `)
        .order('created_at', { ascending: false })
        .range(from, from + pageSize - 1)

      if (error) {
        console.error('Error fetching releases (unfiltered):', error)
        break
      }
      rows.push(...(data ?? []))
      if (!data || data.length < pageSize) break
    }

    const releases = rows.map((release: any) => ({
      id: release.id,
      created_at: release.created_at,
      beer_name: release.beer_name,
      ABV: release.ABV,
      Type: release.Type,
      description: release.description,
      brewery_id: release.brewery_id,
      brewery_id2: release.brewery_id2,
      brewery_id3: release.brewery_id3,
      release_date: release.release_date,
      breweries: {
        id: release.breweries?.id || '',
        name: release.breweries?.name || 'Unknown Brewery',
        location: release.breweries?.location || null,
        Region: release.breweries?.Region || null
      }
    })) as BeerRelease[]

    return releases.map((release) => {
      const slug = generateReleaseSlug(
        release.beer_name,
        release.Type,
        release.breweries.name,
        release.breweries.location || null,
        release.id
      )
      const legacySlug = generateLegacyReleaseSlug(
        release.beer_name,
        release.Type,
        release.breweries.name,
        release.breweries.location || null,
        release.id
      )
      return { ...release, slug, legacySlug }
    })
  } catch (error) {
    console.error('Error fetching releases (unfiltered):', error)
    return []
  }
}

/**
 * Get a release by slug even if it's past the 2-week window (for redirecting expired URLs).
 */
export async function getReleaseBySlugIncludingExpired(slug: string): Promise<BeerReleaseWithSlug | null> {
  const allReleases = await getAllReleasesWithSlugsUnfiltered()
  return findReleaseBySlugOrSuffix(allReleases, slug)
}

/**
 * Get all breweries associated with a release (can have up to 3)
 */
export async function getReleaseBreweries(release: BeerRelease): Promise<any[]> {
  const breweryIds = [
    release.brewery_id,
    release.brewery_id2,
    release.brewery_id3
  ].filter(Boolean) as string[]

  if (breweryIds.length === 0) return []

  try {
    const { data, error } = await supabase
      .from('breweries')
      .select('*')
      .in('id', breweryIds)

    if (error) {
      console.error('Error fetching release breweries:', error)
      return []
    }

    return Promise.all((data || []).map((b) => ensureFreshBreweryImages(b)))
  } catch (error) {
    console.error('Error fetching release breweries:', error)
    return []
  }
}

