// Before rendering: pick a working URL for every photo and put it where the templates expect
// it (imageData), so templates choose the photo layouts exactly like render-slide does.
import { staticPromoUrlForVariant, variantFromUrl } from '../../supabase/functions/_shared/promos'
import { DEFAULT_APP_PHONE, publicPromoAssets } from '../../supabase/functions/_shared/promoAssets'
import {
  COVER_LIST,
  daypartOf,
  PREVIEW_LABELS,
  type CoverPreview,
  type SlideSpec,
} from './shared/slides'
import { resolveColors, type Brand } from './shared/templates'
import type { ReelSpec } from './SlideScene'

/** Older drafts only packed 3 Also-today rows — top up from featured slides. */
function ensureCoverAlsoToday(specs: ReelSpec[]): void {
  const cover = specs.find((s) => s.kind === 'cover')
  if (!cover || cover.kind !== 'cover') return
  const previews = [...(cover.previews ?? [])]
  const want = 1 + COVER_LIST
  if (previews.length >= want) {
    cover.previews = previews.slice(0, want)
    return
  }
  const have = new Set(previews.map((p) => p.itemId).filter(Boolean) as string[])
  for (const s of specs) {
    if (previews.length >= want) break
    if (s.kind !== 'featured') continue
    if (s.itemId && have.has(s.itemId)) continue
    const next: CoverPreview = {
      itemId: s.itemId,
      type: s.item.type,
      label: PREVIEW_LABELS[s.item.type],
      title: s.item.title,
      time: s.item.time,
      brewery: s.item.brewery,
      description: s.item.description ?? s.item.blurb ?? null,
      image: null,
    }
    previews.push(next)
    if (s.itemId) have.add(s.itemId)
  }
  cover.previews = previews
}

/** Resolves to the first URL that loads as an image (CORS-clean), or null. */
async function firstLoadable(urls: (string | null | undefined)[]): Promise<string | null> {
  for (const url of [...new Set(urls.filter(Boolean) as string[])]) {
    const ok = await new Promise<boolean>((resolve) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => resolve(true)
      img.onerror = () => resolve(false)
      img.src = url
    })
    if (ok) return url
  }
  return null
}

type PromoBrand = {
  cta_text?: string | null
  handle?: string | null
  promo_slides?: unknown
  promo_slide_urls?: unknown
} | null

/**
 * Social reels use static storage ads — demote any animated kind:"promo" specs
 * back to the brand’s Supabase storage URLs when available.
 * Paid Ad passes `{ demotePromos: false }` to keep animated templates.
 */
function demotePromosToStatic(specs: ReelSpec[], brand: PromoBrand): ReelSpec[] {
  return specs.map((s) => {
    if (s.kind !== 'promo') return s
    const url = staticPromoUrlForVariant(brand as Record<string, unknown>, s.variant)
    return url ? { kind: 'static' as const, url } : s
  })
}

/** Index to insert the tap-tracker ad: right after the morning block (or releases/cover). */
function tapAdInsertIndex(content: ReelSpec[]): number {
  let lastMorning = -1
  let lastBeforeAfternoon = -1
  for (let i = 0; i < content.length; i++) {
    const s = content[i]
    if (s.kind === 'cover') {
      lastBeforeAfternoon = i
      continue
    }
    if (s.kind !== 'featured') continue
    const part = daypartOf(s.item)
    if (part === 'morning') lastMorning = i
    if (part === 'releases' || part === 'morning') lastBeforeAfternoon = i
  }
  const after = lastMorning >= 0 ? lastMorning : lastBeforeAfternoon
  return after >= 0 ? after + 1 : Math.min(1, content.length)
}

/**
 * For social reels: drop the carousel’s static ad JPEGs / existing promo specs and
 * inject the two Paid Ad templates (tap tracker after morning, app last).
 * Carousel/render-post keeps using static storage ads unchanged.
 */
export function injectPaidAds(
  specs: ReelSpec[],
  opts?: { city?: string | null; cta?: string | null; handle?: string | null }
): ReelSpec[] {
  const city = (opts?.city ?? '').trim() || 'Colorado Springs'
  const cta = opts?.cta?.trim() || 'Get the app · Link in bio'
  const handle = opts?.handle?.trim() || '@hoppenings'

  const content = specs.filter((s) => {
    if (s.kind === 'promo') return false
    if (s.kind === 'chapter') return false // dayparts ride the Next blade, not title cards
    if (s.kind === 'static' && variantFromUrl(s.url)) return false
    return true
  })

  const tap: ReelSpec = {
    kind: 'promo',
    variant: 'tap_tracker',
    city,
    cta,
    handle,
  }
  const app: ReelSpec = {
    kind: 'promo',
    variant: 'app',
    city,
    cta,
    handle,
  }

  const out = [...content]
  out.splice(Math.min(tapAdInsertIndex(out), out.length), 0, tap)
  out.push(app)
  return out
}

/** Deep-copies specs and fills imageData from image.url / image.fallback_url. */
export async function prepareSpecs(
  specs: ReelSpec[],
  brand?: PromoBrand,
  opts?: {
    demotePromos?: boolean
    /** Replace static carousel ads with animated Paid Ad templates (social reels). */
    injectPaidAds?: boolean
    city?: string | null
  }
): Promise<ReelSpec[]> {
  // Drop legacy chapter title cards from older renders (dayparts use the Next blade).
  let preferred: ReelSpec[] = specs.filter((s) => s.kind !== 'chapter')
  if (opts?.injectPaidAds) {
    preferred = injectPaidAds(preferred, {
      city: opts.city,
      cta: brand?.cta_text,
      handle: brand?.handle,
    })
  } else if (opts?.demotePromos !== false) {
    preferred = demotePromosToStatic(preferred, brand ?? null)
  }

  const out = structuredClone(preferred) as ReelSpec[]
  ensureCoverAlsoToday(out)
  await Promise.all(
    out.map(async (s) => {
      if (s.kind === 'featured') {
        s.item.imageData = await firstLoadable([s.item.image?.url, s.item.image?.fallback_url])
      } else if (s.kind === 'cover' && s.previews?.[0]) {
        const hero = s.previews[0]
        hero.imageData = await firstLoadable([hero.image?.url, hero.image?.fallback_url])
      }
    })
  )
  return out
}

/** brand_profiles row -> the Brand object the templates take. */
export async function brandFromRow(
  row: {
    name?: string | null
    colors?: Record<string, string> | null
    logo_url?: string | null
    logo_light_url?: string | null
    handle?: string | null
    cta_text?: string | null
    app_image_url?: string | null
  } | null
): Promise<Brand> {
  return {
    name: row?.name || 'Hoppenings',
    colors: resolveColors(row?.colors),
    logo_url: row?.logo_url ?? null,
    logo_light_url: row?.logo_light_url ?? null,
    handle: row?.handle || '@hoppenings',
    cta_text: row?.cta_text || 'Get the app · Link in bio',
    appImageData: await firstLoadable([
      row?.app_image_url,
      '/HoppeningsIphoneBent.png',
      DEFAULT_APP_PHONE,
    ]),
    promoAssets: publicPromoAssets(),
  }
}

/** Older posts with no slide_specs → static slideshow of image_urls. */
export function specsFromPost(post: {
  slide_specs?: unknown[] | null
  image_urls?: string[] | null
}): ReelSpec[] {
  const specs = Array.isArray(post.slide_specs)
    ? (post.slide_specs as ReelSpec[]).filter((s) => s.kind !== 'chapter')
    : []
  if (specs.length > 0) return specs
  return (post.image_urls ?? []).map((url) => ({ kind: 'static' as const, url }))
}

export type { SlideSpec }

// Re-export for callers that still check URL → variant (Paid Ad, etc.).
export { variantFromUrl }
