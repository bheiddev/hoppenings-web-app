'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Colors } from '@/lib/colors'
import { AdminButton, AdminSpinner } from '@/components/breweriesEventsAdminButtons'
import { getSupabaseBrowser } from '@/lib/supabaseBrowser'
import {
  APP_MOCKUP_MAX_BYTES,
  DEFAULT_BRAND_COLORS,
  IG_CAPTION_LIMIT,
  ITEMS_SELECT,
  ITEM_TYPE_LABEL,
  MAX_FEATURED,
  SHORT_DESC_LIMIT,
  SOCIAL_CITIES_FALLBACK,
  buildDraftToastMessage,
  carouselPreviewUrls,
  compareSocialItemsByDayThenTime,
  denverToday,
  featuredPhotoUrl,
  functionErrorMessage,
  groupSocialItemsByDay,
  itemBreweryPlaceholder,
  itemCostBadge,
  itemOriginalDescription,
  itemSecondLine,
  itemTimeLabel,
  itemTimePlaceholder,
  itemTitle,
  itemTitlePlaceholder,
  itemTypeOf,
  primaryBrewery,
  type BrandColors,
  type BrandFonts,
  type BrandProfile,
  type SocialItemType,
  type SocialPost,
  type SocialPostItem,
  type SocialPostStatus,
} from '@/lib/socialAdmin'
import {
  draftDatesFromStored,
  draftDayHeaderLabel,
  draftFormatLabel,
  encodeDraftFormat,
} from '@/lib/draftFormats'
import { SocialToasts, type SocialToast } from '@/components/admin/social/SocialToasts'
import { PostReelPanel, type ReelTopActions } from '@/components/admin/social/PostReelPanel'
import {
  StaffBreweryLocationPicker,
  staffBreweryOptionLabel,
} from '@/components/admin/StaffBreweryLocationPicker'
import { StaffBreweryBrandingPanel } from '@/components/admin/StaffBreweryBrandingPanel'
import type { StaffBreweryOption } from '@/lib/auth/staffBreweryContext'
import {
  brandProfileFromBreweryAdmin,
  type BreweryAdminBranding,
} from '@/lib/breweryAdminBranding'

const inputStyle = {
  borderColor: Colors.dividerLight,
  color: Colors.textDark,
  backgroundColor: Colors.surface,
} as const

function normalizePost(row: Record<string, unknown>): SocialPost {
  return {
    id: String(row.id),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
    format: String(row.format ?? 'daily'),
    city: (row.city as string | null) ?? null,
    post_date: String(row.post_date ?? ''),
    status: (row.status as SocialPostStatus) || 'draft',
    caption: (row.caption as string | null) ?? null,
    image_urls: Array.isArray(row.image_urls) ? (row.image_urls as string[]) : [],
    slide_count: Number(row.slide_count ?? 0),
    used_llm: Boolean(row.used_llm),
    permalink: (row.permalink as string | null) ?? null,
    error: (row.error as string | null) ?? null,
    approved_by: (row.approved_by as string | null) ?? null,
    approved_at: (row.approved_at as string | null) ?? null,
    published_at: (row.published_at as string | null) ?? null,
    slide_specs: Array.isArray(row.slide_specs) ? (row.slide_specs as unknown[]) : null,
    reel_url: (row.reel_url as string | null) ?? null,
    reel_status:
      (row.reel_status as SocialPost['reel_status']) ?? null,
    reel_error: (row.reel_error as string | null) ?? null,
    reel_rendered_at: (row.reel_rendered_at as string | null) ?? null,
    reel_media_id: (row.reel_media_id as string | null) ?? null,
    reel_permalink: (row.reel_permalink as string | null) ?? null,
    owner_brewery_id: (row.owner_brewery_id as string | null) ?? null,
  }
}

function normalizeItem(row: Record<string, unknown>): SocialPostItem {
  const itemType = (row.item_type as SocialItemType) || 'event'
  return {
    id: String(row.id),
    post_id: String(row.post_id),
    item_type: itemType,
    event_id: (row.event_id as string | null) ?? null,
    release_id: row.release_id == null ? null : Number(row.release_id),
    deal_id: (row.deal_id as string | null) ?? null,
    position: Number(row.position ?? 0),
    included: row.included !== false,
    featured: Boolean(row.featured),
    short_description: (row.short_description as string | null) ?? null,
    image_override_url: (row.image_override_url as string | null) ?? null,
    title_override: (row.title_override as string | null) ?? null,
    time_override: (row.time_override as string | null) ?? null,
    brewery_override: (row.brewery_override as string | null) ?? null,
    description_override: (row.description_override as string | null) ?? null,
    events_base: (row.events_base as SocialPostItem['events_base']) ?? null,
    beer_releases_base:
      (row.beer_releases_base as SocialPostItem['beer_releases_base']) ?? null,
    happy_hour_deals: (row.happy_hour_deals as SocialPostItem['happy_hour_deals']) ?? null,
  }
}

function normalizeBrand(row: Record<string, unknown>): BrandProfile {
  return {
    id: String(row.id),
    slug: String(row.slug ?? 'hoppenings'),
    name: String(row.name ?? 'Hoppenings'),
    colors: { ...DEFAULT_BRAND_COLORS, ...((row.colors as Partial<BrandColors>) || {}) },
    fonts: ((row.fonts as BrandFonts) || {}) as BrandFonts,
    logo_url: (row.logo_url as string | null) ?? null,
    logo_light_url: (row.logo_light_url as string | null) ?? null,
    app_image_url: (row.app_image_url as string | null) ?? null,
    reel_audio_url: (row.reel_audio_url as string | null) ?? null,
    handle: String(row.handle ?? '@hoppenings'),
    cta_text: String(row.cta_text ?? 'Get the app · Link in bio'),
    is_default: Boolean(row.is_default),
  }
}

function sectionItems(
  items: SocialPostItem[],
  type: SocialItemType,
  periodDates: string[],
) {
  const ofType = items.filter((i) => itemTypeOf(i) === type)
  const sortFn = (a: SocialPostItem, b: SocialPostItem) =>
    periodDates.length > 1
      ? compareSocialItemsByDayThenTime(a, b, periodDates)
      : a.position - b.position
  const included = ofType.filter((i) => i.included).sort(sortFn)
  const excluded = ofType.filter((i) => !i.included).sort(sortFn)
  return { ofType, included, excluded, ordered: [...included, ...excluded] }
}

function itemMatchesBrewery(item: SocialPostItem, breweryId: string): boolean {
  const brewery = primaryBrewery(item)
  if (brewery?.id === breweryId) return true
  const release = item.beer_releases_base
  if (!release) return false
  for (const key of ['b1', 'b2', 'b3'] as const) {
    const b = release[key]
    const one = Array.isArray(b) ? b[0] : b
    if (one && typeof one === 'object' && 'id' in one && String((one as { id: string }).id) === breweryId) {
      return true
    }
  }
  return false
}

function itemMatchesAnyBrewery(item: SocialPostItem, breweryIds: string[]): boolean {
  if (breweryIds.length === 0) return true
  return breweryIds.some((id) => itemMatchesBrewery(item, id))
}

export function SocialSection({
  cities = [],
  canPublishToInstagram = true,
  staffBreweryId = null,
  staffBreweryName = null,
  staffBreweries = null,
  onStaffBreweryChange,
  staffBranding = null,
  onStaffBrandingSaved,
}: {
  cities?: string[]
  /** Platform admins only — staff brewery admin cannot publish to @hoppenings. */
  canPublishToInstagram?: boolean
  /** When set, only show / keep items for this brewery. */
  staffBreweryId?: string | null
  staffBreweryName?: string | null
  /** Staff multi-location picker (replaces City on the draft bar). */
  staffBreweries?: StaffBreweryOption[] | null
  onStaffBreweryChange?: (breweryId: string) => void
  staffBranding?: BreweryAdminBranding | null
  onStaffBrandingSaved?: (next: BreweryAdminBranding) => void
}) {
  const isStaffSocial = Boolean(staffBreweryId) || Boolean(staffBreweries && staffBreweries.length > 0)
  const cityOptions = useMemo(() => {
    const cleaned = cities.map((c) => c.trim()).filter(Boolean)
    return cleaned.length > 0 ? cleaned : [...SOCIAL_CITIES_FALLBACK]
  }, [cities])
  const defaultCity =
    cityOptions.find((c) => c.localeCompare('Colorado Springs', undefined, { sensitivity: 'base' }) === 0) ??
    cityOptions[0]

  /** Social-local location scope: `"all"` or a brewery uuid. Defaults to All. */
  const [staffLocationFilter, setStaffLocationFilter] = useState<string>('all')

  const staffScopeIds = useMemo(() => {
    if (!isStaffSocial) return [] as string[]
    if (staffLocationFilter === 'all') {
      return (staffBreweries ?? []).map((b) => b.id).filter(Boolean)
    }
    return [staffLocationFilter]
  }, [isStaffSocial, staffBreweries, staffLocationFilter])

  const staffSelected = useMemo(() => {
    if (staffLocationFilter === 'all') return null
    return staffBreweries?.find((b) => b.id === staffLocationFilter) ?? null
  }, [staffBreweries, staffLocationFilter])

  const brandingBrewery =
    staffSelected ??
    staffBreweries?.find((b) => b.id === staffBreweryId) ??
    staffBreweries?.[0] ??
    null

  const staffDraftCity =
    brandingBrewery?.region?.trim() ||
    brandingBrewery?.location?.trim() ||
    defaultCity

  const brandingBreweryId = brandingBrewery?.id ?? staffBreweryId

  const [posts, setPosts] = useState<SocialPost[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [localItems, setLocalItems] = useState<SocialPostItem[]>([])
  const [brand, setBrand] = useState<BrandProfile | null>(null)

  const todayYmd = denverToday()
  const [draftStart, setDraftStart] = useState(todayYmd)
  const [draftEnd, setDraftEnd] = useState(todayYmd)
  const [draftCity, setDraftCity] = useState(defaultCity)
  /** Included item ids when the selected post was last loaded / rebuilt — used to show Rebuild. */
  const [baselineIncluded, setBaselineIncluded] = useState('')

  useEffect(() => {
    if (isStaffSocial) return
    if (!cityOptions.includes(draftCity)) {
      setDraftCity(defaultCity)
    }
  }, [cityOptions, defaultCity, draftCity, isStaffSocial])

  const [caption, setCaption] = useState('')
  const [captionVisible, setCaptionVisible] = useState(false)
  const [editingItemId, setEditingItemId] = useState<string | null>(null)

  const [slidesStale, setSlidesStale] = useState(false)
  const [itemsDirty, setItemsDirty] = useState(false)
  const [captionDirty, setCaptionDirty] = useState(false)

  const [building, setBuilding] = useState(false)
  const [buildingCaption, setBuildingCaption] = useState(false)
  const [rendering, setRendering] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [savingCaption, setSavingCaption] = useState(false)
  const [savingItems, setSavingItems] = useState(false)
  const [savingBrand, setSavingBrand] = useState(false)
  const [loadingPosts, setLoadingPosts] = useState(true)
  const [loadingDetail, setLoadingDetail] = useState(false)

  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const [publishConfirm, setPublishConfirm] = useState(false)
  const [brandOpen, setBrandOpen] = useState(false)
  const [toasts, setToasts] = useState<SocialToast[]>([])
  const [reelActions, setReelActions] = useState<ReelTopActions | null>(null)
  const toastSeq = useRef(0)

  const selected = useMemo(
    () => posts.find((p) => p.id === selectedId) ?? null,
    [posts, selectedId]
  )

  const toast = useCallback((kind: SocialToast['kind'], message: string) => {
    const id = `t-${++toastSeq.current}`
    setToasts((prev) => [...prev, { id, kind, message }])
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 7000)
  }, [])

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const refreshPosts = useCallback(async () => {
    setLoadingPosts(true)
    const supabase = getSupabaseBrowser()
    let query = supabase
      .from('social_posts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(30)
    // Brewery staff only see drafts owned by their locations.
    if (isStaffSocial && staffScopeIds.length === 1) {
      query = query.eq('owner_brewery_id', staffScopeIds[0])
    } else if (isStaffSocial && staffScopeIds.length > 1) {
      query = query.in('owner_brewery_id', staffScopeIds)
    }
    const { data, error } = await query
    if (error) {
      toast(
        'error',
        /owner_brewery_id|column|schema cache/i.test(error.message)
          ? 'Social drafts need a quick database update. Ask Hoppenings to apply the latest SQL.'
          : error.message,
      )
      setPosts([])
      setLoadingPosts(false)
      return
    }
    setPosts((data ?? []).map((r) => normalizePost(r as Record<string, unknown>)))
    setLoadingPosts(false)
  }, [toast, isStaffSocial, staffScopeIds])

  const loadBrand = useCallback(async () => {
    if (isStaffSocial) {
      const name =
        brandingBrewery?.name ||
        staffBreweryName ||
        'Brewery'
      const brandingForScope =
        staffBranding && brandingBreweryId && staffBranding.breweryId === brandingBreweryId
          ? staffBranding
          : null
      setBrand(
        brandProfileFromBreweryAdmin(brandingForScope, {
          name,
          breweryId: brandingBreweryId,
        }),
      )
      return
    }
    const supabase = getSupabaseBrowser()
    const { data, error } = await supabase
      .from('brand_profiles')
      .select('*')
      .eq('slug', 'hoppenings')
      .maybeSingle()
    if (error) {
      toast('error', error.message)
      return
    }
    if (data) setBrand(normalizeBrand(data as Record<string, unknown>))
  }, [
    toast,
    isStaffSocial,
    staffBranding,
    brandingBrewery,
    brandingBreweryId,
    staffBreweryName,
  ])

  const loadItems = useCallback(
    async (postId: string) => {
      setLoadingDetail(true)
      const supabase = getSupabaseBrowser()
      const { data, error } = await supabase
        .from('social_post_items')
        .select(ITEMS_SELECT)
        .eq('post_id', postId)
        .order('position')
      if (error) {
        toast('error', error.message)
        setLocalItems([])
        setBaselineIncluded('')
        setLoadingDetail(false)
        return
      }
      let normalized = (data ?? []).map((r) => normalizeItem(r as Record<string, unknown>))
      if (isStaffSocial && staffScopeIds.length > 0) {
        normalized = normalized.map((item) =>
          itemMatchesAnyBrewery(item, staffScopeIds)
            ? item
            : { ...item, included: false },
        )
      }
      setLocalItems(normalized)
      setBaselineIncluded(
        normalized
          .filter((i) => i.included)
          .map((i) => i.id)
          .sort()
          .join(',')
      )
      setItemsDirty(
        Boolean(isStaffSocial && staffScopeIds.length > 0 && normalized.some((i) => !i.included)),
      )
      setLoadingDetail(false)
    },
    [toast, isStaffSocial, staffScopeIds]
  )

  const selectPost = useCallback(
    async (post: SocialPost) => {
      setSelectedId(post.id)
      setCaption(post.caption ?? '')
      setCaptionVisible(Boolean(post.caption?.trim()))
      setCaptionDirty(false)
      setSlidesStale(false)
      setEditingItemId(null)
      setPublishConfirm(false)
      await loadItems(post.id)
    },
    [loadItems]
  )

  useEffect(() => {
    void refreshPosts()
    void loadBrand()
  }, [refreshPosts, loadBrand])

  useEffect(() => {
    // Switching staff location clears the selected draft.
    if (!isStaffSocial) return
    setSelectedId(null)
    setLocalItems([])
    setBaselineIncluded('')
  }, [isStaffSocial, staffLocationFilter])

  useEffect(() => {
    if (!selectedId || captionDirty) return
    const post = posts.find((p) => p.id === selectedId)
    if (post) setCaption(post.caption ?? '')
  }, [posts, selectedId, captionDirty])

  const needsPoll = posts.some((p) => p.status === 'rendering' || p.status === 'publishing')
  useEffect(() => {
    if (!needsPoll) return
    const id = window.setInterval(() => {
      void refreshPosts()
    }, 3000)
    return () => window.clearInterval(id)
  }, [needsPoll, refreshPosts])

  async function invokeAndRefresh(
    name: string,
    body: Record<string, unknown>
  ): Promise<{ data: unknown; errorMsg: string | null }> {
    const supabase = getSupabaseBrowser()
    const { data, error } = await supabase.functions.invoke(name, { body })
    const errMsg = await functionErrorMessage(data, error)
    if (error || (data && typeof data === 'object' && 'error' in (data as object))) {
      toast('error', errMsg)
      await refreshPosts()
      if (selectedId) await loadItems(selectedId)
      return { data, errorMsg: errMsg }
    }
    await refreshPosts()
    return { data, errorMsg: null }
  }

  async function selectBuiltPost(postId: string) {
    const supabase = getSupabaseBrowser()
    const { data: postRow } = await supabase
      .from('social_posts')
      .select('*')
      .eq('id', postId)
      .maybeSingle()
    if (postRow) {
      await selectPost(normalizePost(postRow as Record<string, unknown>))
    } else {
      setSelectedId(postId)
      await loadItems(postId)
    }
  }

  async function handleBuildDraft() {
    if (building) return
    setBuilding(true)
    try {
      const start = draftStart <= draftEnd ? draftStart : draftEnd
      const end = draftStart <= draftEnd ? draftEnd : draftStart
      const ownerId =
        staffLocationFilter === 'all'
          ? brandingBreweryId
          : staffLocationFilter
      const { data, errorMsg } = await invokeAndRefresh('build-draft', {
        date: start,
        end_date: end,
        city: isStaffSocial ? staffDraftCity : draftCity,
        format: encodeDraftFormat(start, end),
        ...(isStaffSocial && staffScopeIds.length > 0
          ? {
              brewery_id: ownerId,
              brewery_ids: staffScopeIds,
            }
          : {}),
      })
      if (errorMsg) return
      const result = data as {
        post_id?: string
        found?: { events?: number; releases?: number; deals?: number }
        included?: number
        warning?: string
      }
      toast('success', buildDraftToastMessage(result))
      if (result.warning) toast('warning', result.warning)
      await refreshPosts()
      if (result.post_id) await selectBuiltPost(result.post_id)
    } finally {
      setBuilding(false)
    }
  }

  async function handleRebuildDraft() {
    if (!selected || building) return
    if (['publishing', 'published'].includes(selected.status)) return
    setBuilding(true)
    try {
      if (itemsDirty) {
        const ok = await saveItems({ quiet: true })
        if (!ok) return
      }
      const { data, errorMsg } = await invokeAndRefresh('build-draft', {
        post_id: selected.id,
      })
      if (errorMsg) return
      const result = data as {
        post_id?: string
        found?: { events?: number; releases?: number; deals?: number }
        included?: number
        rebuilt?: boolean
        warning?: string
      }
      toast('success', buildDraftToastMessage({ ...result, rebuilt: true }))
      if (result.warning) toast('warning', result.warning)
      setSlidesStale(true)
      await refreshPosts()
      await selectBuiltPost(selected.id)
    } finally {
      setBuilding(false)
    }
  }

  async function handleBuildCaption() {
    if (!selected || buildingCaption) return
    if (['publishing', 'published'].includes(selected.status)) return
    setBuildingCaption(true)
    try {
      if (itemsDirty) {
        const ok = await saveItems({ quiet: true })
        if (!ok) return
      }
      const { data, errorMsg } = await invokeAndRefresh('build-draft', {
        post_id: selected.id,
        caption_only: true,
      })
      if (errorMsg) return
      const result = data as { caption?: string; warning?: string }
      if (result.warning) toast('warning', result.warning)
      toast('success', 'Instagram caption built')
      setCaptionDirty(false)
      setCaptionVisible(true)
      await refreshPosts()
      const supabase = getSupabaseBrowser()
      const { data: postRow } = await supabase
        .from('social_posts')
        .select('*')
        .eq('id', selected.id)
        .maybeSingle()
      if (postRow) {
        const normalized = normalizePost(postRow as Record<string, unknown>)
        setPosts((prev) => {
          const others = prev.filter((p) => p.id !== normalized.id)
          return [normalized, ...others]
        })
        setCaption(normalized.caption ?? '')
        setCaptionDirty(false)
        setCaptionVisible(Boolean(normalized.caption?.trim()))
      }
    } finally {
      setBuildingCaption(false)
    }
  }

  async function saveCaption() {
    if (!selected || savingCaption) return
    setSavingCaption(true)
    try {
      const supabase = getSupabaseBrowser()
      const { error } = await supabase
        .from('social_posts')
        .update({ caption })
        .eq('id', selected.id)
      if (error) {
        toast('error', error.message)
        return
      }
      setCaptionDirty(false)
      toast('success', 'Caption saved')
      await refreshPosts()
    } finally {
      setSavingCaption(false)
    }
  }

  async function saveItems(opts?: { quiet?: boolean }) {
    if (!selected || savingItems) return false
    setSavingItems(true)
    try {
      const supabase = getSupabaseBrowser()
      for (const item of localItems) {
        const { error } = await supabase
          .from('social_post_items')
          .update({
            position: item.position,
            included: item.included,
            featured: item.featured,
            short_description: item.short_description,
            title_override: item.title_override,
            time_override: item.time_override,
            brewery_override: item.brewery_override,
            description_override: item.description_override,
            image_override_url: item.image_override_url,
          })
          .eq('id', item.id)
        if (error) {
          toast('error', error.message)
          return false
        }
      }
      setItemsDirty(false)
      setSlidesStale(true)
      if (!opts?.quiet) toast('success', 'Items saved')
      await refreshPosts()
      return true
    } finally {
      setSavingItems(false)
    }
  }

  async function saveUnsavedEdits() {
    if (!selected) return true
    if (captionDirty) {
      const supabase = getSupabaseBrowser()
      const { error } = await supabase
        .from('social_posts')
        .update({ caption })
        .eq('id', selected.id)
      if (error) {
        toast('error', error.message)
        return false
      }
      setCaptionDirty(false)
    }
    if (itemsDirty) {
      const ok = await saveItems()
      if (!ok) return false
    }
    return true
  }

  async function handleRender() {
    if (!selected || rendering) return
    if (['publishing', 'published'].includes(selected.status)) return
    setRendering(true)
    try {
      const ok = await saveUnsavedEdits()
      if (!ok) return
      const { data, errorMsg } = await invokeAndRefresh('render-post', {
        post_id: selected.id,
      })
      if (errorMsg) return
      const result = data as { warning?: string; slide_count?: number }
      setSlidesStale(false)
      toast('success', `Rendered ${result.slide_count ?? ''} slides`.trim())
      if (result.warning) toast('warning', result.warning)
      await loadItems(selected.id)
    } finally {
      setRendering(false)
    }
  }

  async function handlePublish() {
    if (!selected || publishing) return
    if (!canPublishToInstagram) {
      toast('warning', 'Instagram publishing is limited to Hoppenings admins')
      return
    }
    setPublishing(true)
    try {
      const { errorMsg } = await invokeAndRefresh('publish-post', {
        post_id: selected.id,
      })
      if (errorMsg) return
      toast('success', 'Published to Instagram')
      setPublishConfirm(false)
      await refreshPosts()
    } finally {
      setPublishing(false)
    }
  }

  function markItemsDirty(next: SocialPostItem[]) {
    setLocalItems(next)
    setItemsDirty(true)
    setSlidesStale(true)
  }

  function moveItemWithinType(id: string, dir: -1 | 1) {
    const item = localItems.find((i) => i.id === id)
    if (!item) return
    const type = itemTypeOf(item)
    const peers = localItems
      .filter((i) => itemTypeOf(i) === type)
      .sort((a, b) => a.position - b.position)
    const idx = peers.findIndex((i) => i.id === id)
    const swap = idx + dir
    if (idx < 0 || swap < 0 || swap >= peers.length) return
    const a = peers[idx]
    const b = peers[swap]
    markItemsDirty(
      localItems.map((row) => {
        if (row.id === a.id) return { ...row, position: b.position }
        if (row.id === b.id) return { ...row, position: a.position }
        return row
      })
    )
  }

  function toggleIncluded(id: string) {
    markItemsDirty(
      localItems.map((i) => (i.id === id ? { ...i, included: !i.included } : i))
    )
  }

  function toggleFeatured(id: string) {
    const item = localItems.find((i) => i.id === id)
    if (!item) return
    if (item.featured) {
      markItemsDirty(localItems.map((i) => (i.id === id ? { ...i, featured: false } : i)))
      return
    }
    const featuredCount = localItems.filter((i) => i.featured).length
    if (featuredCount >= MAX_FEATURED) {
      toast('warning', `Only ${MAX_FEATURED} featured items; unstar one first`)
      return
    }
    markItemsDirty(localItems.map((i) => (i.id === id ? { ...i, featured: true } : i)))
  }

  function updateItem(
    id: string,
    patch: Partial<
      Pick<
        SocialPostItem,
        | 'title_override'
        | 'time_override'
        | 'brewery_override'
        | 'description_override'
        | 'short_description'
        | 'image_override_url'
      >
    >
  ) {
    markItemsDirty(localItems.map((i) => (i.id === id ? { ...i, ...patch } : i)))
  }

  const isPublished = selected?.status === 'published'
  const hasUnsaved = captionDirty || itemsDirty
  const hasRendered = (selected?.image_urls?.length ?? 0) > 0
  const canRender =
    !!selected && !['publishing', 'published'].includes(selected.status) && !rendering
  const showReRender = hasRendered || slidesStale
  const canBuildCaption =
    !!selected &&
    hasRendered &&
    !['publishing', 'published', 'rendering'].includes(selected.status) &&
    !buildingCaption &&
    !rendering
  const liveCaption = captionDirty ? caption : selected?.caption ?? caption
  const canPublish =
    canPublishToInstagram &&
    !!selected &&
    ['pending_review', 'approved', 'failed', 'draft'].includes(selected.status) &&
    hasRendered &&
    Boolean(liveCaption?.trim()) &&
    !hasUnsaved &&
    !publishing &&
    !slidesStale

  const visibleItems = useMemo(
    () =>
      isStaffSocial && staffScopeIds.length > 0
        ? localItems.filter((item) => itemMatchesAnyBrewery(item, staffScopeIds))
        : localItems,
    [localItems, isStaffSocial, staffScopeIds],
  )

  const currentIncludedKey = useMemo(
    () =>
      localItems
        .filter((i) => i.included)
        .map((i) => i.id)
        .sort()
        .join(','),
    [localItems]
  )
  const needsRebuild =
    !!selected &&
    !['publishing', 'published'].includes(selected.status) &&
    baselineIncluded !== '' &&
    currentIncludedKey !== baselineIncluded

  const periodDates = useMemo(
    () => (selected ? draftDatesFromStored(selected.format, selected.post_date) : []),
    [selected],
  )
  const multiDay = periodDates.length > 1

  const featuredItems = useMemo(() => {
    const starred = visibleItems.filter((i) => i.featured)
    if (multiDay) {
      return [...starred].sort((a, b) => compareSocialItemsByDayThenTime(a, b, periodDates))
    }
    return starred.sort((a, b) => a.position - b.position)
  }, [visibleItems, multiDay, periodDates])

  const featuredDayGroups = useMemo(
    () => (multiDay ? groupSocialItemsByDay(featuredItems, periodDates) : null),
    [multiDay, featuredItems, periodDates],
  )

  const releases = useMemo(
    () => sectionItems(visibleItems, 'release', periodDates),
    [visibleItems, periodDates],
  )
  const events = useMemo(
    () => sectionItems(visibleItems, 'event', periodDates),
    [visibleItems, periodDates],
  )
  const deals = useMemo(
    () => sectionItems(visibleItems, 'deal', periodDates),
    [visibleItems, periodDates],
  )

  return (
    <section className="space-y-6 min-w-0 max-w-full overflow-x-hidden">
      <SocialToasts toasts={toasts} onDismiss={dismissToast} />

      <div>
        <h2
          className="text-2xl font-bold"
          style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          Social
        </h2>
        <p className="mt-1 text-sm max-w-3xl" style={{ color: Colors.textSecondary }}>
          {isStaffSocial
            ? `Build social drafts for ${
                staffLocationFilter === 'all'
                  ? 'all your locations'
                  : staffSelected
                    ? staffBreweryOptionLabel(staffSelected)
                    : staffBreweryName || 'your brewery'
              }. Hoppenings publishes the final post for you.`
            : 'Build a draft, star what matters, render slides, then write the caption before publishing.'}
        </p>
      </div>

      <div
        className="flex flex-wrap items-end gap-3 rounded-lg border p-4"
        style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
      >
        <div>
          <label className="block text-xs font-medium mb-1" style={{ color: Colors.textSecondary }}>
            Start
          </label>
          <input
            type="date"
            value={draftStart}
            onChange={(e) => {
              const next = e.target.value
              setDraftStart(next)
              if (next > draftEnd) setDraftEnd(next)
            }}
            className="px-3 py-2 border rounded text-sm"
            style={inputStyle}
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1" style={{ color: Colors.textSecondary }}>
            End
          </label>
          <input
            type="date"
            value={draftEnd}
            min={draftStart}
            onChange={(e) => setDraftEnd(e.target.value)}
            className="px-3 py-2 border rounded text-sm"
            style={inputStyle}
          />
        </div>
        {isStaffSocial && staffBreweries && staffBreweries.length > 0 ? (
          <div className="pb-0.5">
            <StaffBreweryLocationPicker
              breweries={staffBreweries}
              value={staffLocationFilter}
              allowAll
              onChange={(id) => {
                setStaffLocationFilter(id)
                if (id !== 'all') onStaffBreweryChange?.(id)
              }}
            />
          </div>
        ) : (
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: Colors.textSecondary }}>
              City
            </label>
            <select
              value={draftCity}
              onChange={(e) => setDraftCity(e.target.value)}
              className="px-3 py-2 border rounded text-sm"
              style={inputStyle}
            >
              {cityOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 pb-0.5">
          <AdminButton
            variant="save"
            loading={building}
            disabled={building}
            onClick={() => void (needsRebuild ? handleRebuildDraft() : handleBuildDraft())}
          >
            {needsRebuild ? 'Rebuild draft' : 'Build draft'}
          </AdminButton>
          <AdminButton
            variant="save"
            loading={rendering}
            disabled={!canRender}
            onClick={() => void handleRender()}
          >
            {showReRender ? 'Re-render' : 'Render'}
          </AdminButton>
          <AdminButton
            variant="save"
            loading={buildingCaption}
            disabled={!canBuildCaption}
            onClick={() => void handleBuildCaption()}
          >
            Build Caption
          </AdminButton>
          {canPublishToInstagram ? (
            <AdminButton
              variant="save"
              loading={publishing}
              disabled={!canPublish}
              onClick={() => setPublishConfirm(true)}
            >
              Publish to Instagram
            </AdminButton>
          ) : null}
          <AdminButton
            variant="save"
            loading={Boolean(reelActions?.building || reelActions?.preparing)}
            disabled={!reelActions?.canBuild}
            onClick={() => reelActions?.onBuild()}
          >
            {reelActions?.building ? `Build reel ${reelActions.progress}%` : 'Build reel'}
          </AdminButton>
          {canPublishToInstagram ? (
            <AdminButton
              variant="save"
              loading={Boolean(reelActions?.publishing)}
              disabled={!reelActions?.canPublish}
              onClick={() => reelActions?.onPublish()}
            >
              Publish reel
            </AdminButton>
          ) : null}
          {itemsDirty && !isPublished ? (
            <AdminButton
              variant="save"
              loading={savingItems}
              disabled={savingItems}
              onClick={() => void saveItems()}
            >
              Save items
            </AdminButton>
          ) : null}
          {captionVisible && captionDirty && !isPublished ? (
            <AdminButton
              variant="save"
              loading={savingCaption}
              disabled={savingCaption}
              onClick={() => void saveCaption()}
            >
              Save caption
            </AdminButton>
          ) : null}
        </div>
      </div>

      <div className="space-y-4">
        <div
          className="rounded-lg border p-4 space-y-5 min-h-[320px] min-w-0 overflow-x-hidden"
          style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
        >
          {!selected ? (
            <p className="text-sm" style={{ color: Colors.textSecondary }}>
              Select a post to review and edit.
            </p>
          ) : loadingDetail ? (
            <div className="flex items-center gap-2 text-sm" style={{ color: Colors.textSecondary }}>
              <AdminSpinner /> Loading post…
            </div>
          ) : (
            <>
              {selected.error ? (
                <div
                  className="rounded border px-3 py-2 text-sm"
                  style={{ borderColor: Colors.error, backgroundColor: '#FEE2E2', color: Colors.error }}
                >
                  {selected.error}
                </div>
              ) : null}

              {slidesStale && selected.status !== 'published' ? (
                <div
                  className="rounded border px-3 py-2 text-sm"
                  style={{
                    borderColor: Colors.warning,
                    backgroundColor: '#FFF8E7',
                    color: '#856404',
                  }}
                >
                  Slides are out of date. Re-render to see changes.
                </div>
              ) : null}

              {/* Items first */}
              <div className="space-y-5">
                <ItemTypeSection
                  title="New releases"
                  section={releases}
                  periodDates={periodDates}
                  isPublished={isPublished}
                  editingItemId={editingItemId}
                  setEditingItemId={setEditingItemId}
                  onMove={moveItemWithinType}
                  onToggleIncluded={toggleIncluded}
                  onToggleFeatured={toggleFeatured}
                  onUpdate={updateItem}
                />
                <ItemTypeSection
                  title="Events"
                  section={events}
                  periodDates={periodDates}
                  isPublished={isPublished}
                  editingItemId={editingItemId}
                  setEditingItemId={setEditingItemId}
                  onMove={moveItemWithinType}
                  onToggleIncluded={toggleIncluded}
                  onToggleFeatured={toggleFeatured}
                  onUpdate={updateItem}
                />
                <ItemTypeSection
                  title="Happy hours"
                  section={deals}
                  periodDates={periodDates}
                  isPublished={isPublished}
                  editingItemId={editingItemId}
                  setEditingItemId={setEditingItemId}
                  onMove={moveItemWithinType}
                  onToggleIncluded={toggleIncluded}
                  onToggleFeatured={toggleFeatured}
                  onUpdate={updateItem}
                />
              </div>

              {/* Featured — compact photos, caption fields arrow-navigable */}
              {featuredItems.length > 0 ? (
                <div className="space-y-4">
                  {(featuredDayGroups ?? [{ date: '', items: featuredItems }]).map((group) => {
                    const baseIndex = featuredItems.findIndex((i) => i.id === group.items[0]?.id)
                    return (
                      <div key={group.date || 'featured'} className="space-y-2">
                        {group.date && multiDay ? (
                          <h4
                            className="text-sm font-semibold"
                            style={{
                              color: Colors.primaryDark,
                              fontFamily: 'var(--font-fjalla-one)',
                            }}
                          >
                            {draftDayHeaderLabel(group.date)}
                          </h4>
                        ) : null}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          {group.items.map((item, localIndex) => {
                            const index = baseIndex >= 0 ? baseIndex + localIndex : localIndex
                            const photo = featuredPhotoUrl(item)
                            const desc = item.description_override ?? ''
                            const type = itemTypeOf(item)
                            return (
                              <div
                                key={item.id}
                                className="flex flex-col gap-2 rounded border p-3 min-w-0"
                                style={{
                                  borderColor: Colors.dividerLight,
                                  backgroundColor: Colors.surfaceLight,
                                }}
                              >
                                <div
                                  className="h-16 w-full rounded border overflow-hidden flex items-center justify-center text-[10px]"
                                  style={{
                                    borderColor: Colors.dividerLight,
                                    backgroundColor: Colors.surface,
                                    color: Colors.textMuted,
                                  }}
                                >
                                  {photo ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={photo} alt="" className="h-full w-full object-cover" />
                                  ) : (
                                    'No photo'
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded"
                                      style={{
                                        backgroundColor: Colors.dividerLight,
                                        color: Colors.textDark,
                                      }}
                                    >
                                      {ITEM_TYPE_LABEL[type]}
                                    </span>
                                    <span
                                      className="text-sm font-semibold truncate"
                                      style={{ color: Colors.textDark }}
                                    >
                                      {itemTitle(item)}
                                    </span>
                                  </div>
                                  <p
                                    className="text-xs truncate"
                                    style={{ color: Colors.textSecondary }}
                                  >
                                    {itemSecondLine(item)}
                                  </p>
                                </div>
                                <textarea
                                  data-featured-caption={index}
                                  disabled={isPublished}
                                  value={desc}
                                  placeholder={itemOriginalDescription(item)}
                                  onChange={(e) =>
                                    updateItem(item.id, {
                                      description_override: e.target.value.trim()
                                        ? e.target.value
                                        : null,
                                    })
                                  }
                                  onKeyDown={(e) => {
                                    const el = e.currentTarget
                                    const atStart =
                                      el.selectionStart === 0 && el.selectionEnd === 0
                                    const atEnd =
                                      el.selectionStart === el.value.length &&
                                      el.selectionEnd === el.value.length
                                    const focusCaption = (i: number, place: 'start' | 'end') => {
                                      const target = document.querySelector<HTMLTextAreaElement>(
                                        `textarea[data-featured-caption="${i}"]`,
                                      )
                                      if (!target) return
                                      target.focus()
                                      const len = target.value.length
                                      const pos = place === 'end' ? len : 0
                                      target.setSelectionRange(pos, pos)
                                    }
                                    if (
                                      (e.key === 'ArrowUp' || e.key === 'ArrowLeft') &&
                                      atStart &&
                                      index > 0
                                    ) {
                                      e.preventDefault()
                                      focusCaption(index - 1, 'end')
                                    } else if (
                                      (e.key === 'ArrowDown' || e.key === 'ArrowRight') &&
                                      atEnd &&
                                      index < featuredItems.length - 1
                                    ) {
                                      e.preventDefault()
                                      focusCaption(index + 1, 'start')
                                    }
                                  }}
                                  rows={3}
                                  className="mt-auto w-full px-2 py-1.5 border rounded text-sm"
                                  style={inputStyle}
                                />
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : null}

              {(() => {
                const previewUrls = selected ? carouselPreviewUrls(selected) : []
                if (!previewUrls.length) return null
                return (
                <div className="flex flex-wrap gap-2">
                  {previewUrls.map((url, i) => (
                    <button
                      key={`${url}-${i}`}
                      type="button"
                      onClick={() => setLightboxUrl(url)}
                      className="rounded border overflow-hidden w-[calc(50%-0.25rem)] sm:w-[140px] md:w-[160px]"
                      style={{
                        aspectRatio: '4 / 5',
                        borderColor: Colors.dividerLight,
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={url}
                        alt={`Slide ${i + 1}`}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ))}
                </div>
                )
              })()}

              <PostReelPanel
                post={selected}
                brand={brand}
                omitHoppeningsAds={isStaffSocial}
                onPostUpdated={async () => {
                  await refreshPosts()
                }}
                toast={toast}
                onTopActionsChange={setReelActions}
              />

              {captionVisible ? (
                <div>
                  <textarea
                    value={caption}
                    disabled={isPublished}
                    onChange={(e) => {
                      setCaption(e.target.value)
                      setCaptionDirty(true)
                    }}
                    rows={5}
                    className="w-full px-3 py-2 border rounded text-sm"
                    style={inputStyle}
                    aria-label="Instagram caption"
                  />
                  <div className="mt-1 text-right text-xs">
                    <span
                      style={{
                        color:
                          caption.length > IG_CAPTION_LIMIT ? Colors.error : Colors.textSecondary,
                      }}
                    >
                      {caption.length} / {IG_CAPTION_LIMIT}
                    </span>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>

        <div
          className="rounded-lg border overflow-hidden min-w-0"
          style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
        >
          <div
            className="px-3 py-2 text-sm font-semibold border-b"
            style={{
              borderColor: Colors.dividerLight,
              backgroundColor: Colors.surfaceLight,
              color: Colors.textDark,
              fontFamily: 'var(--font-fjalla-one)',
            }}
          >
            Recent posts
          </div>
          {loadingPosts ? (
            <div className="p-4 flex items-center gap-2 text-sm" style={{ color: Colors.textSecondary }}>
              <AdminSpinner /> Loading…
            </div>
          ) : posts.length === 0 ? (
            <p className="p-4 text-sm" style={{ color: Colors.textSecondary }}>
              No posts yet. Build a draft to start.
            </p>
          ) : (
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 divide-y sm:divide-y-0 sm:gap-px max-h-[360px] overflow-y-auto" style={{ backgroundColor: Colors.dividerLight }}>
              {posts.map((p) => {
                const selectedRow = p.id === selectedId
                return (
                  <li key={p.id} style={{ backgroundColor: selectedRow ? Colors.surfaceLight : Colors.surface }}>
                    <button
                      type="button"
                      onClick={() => void selectPost(p)}
                      className="w-full text-left px-3 py-2.5 hover:opacity-90 transition-opacity"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold" style={{ color: Colors.textDark }}>
                          {p.post_date}
                          {p.format && p.format !== 'daily' ? (
                            <span
                              className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide"
                              style={{ color: Colors.textSecondary }}
                            >
                              {draftFormatLabel(p.format)}
                            </span>
                          ) : null}
                        </span>
                        {p.status === 'published' && p.permalink ? (
                          <span
                            className="text-[10px] font-semibold uppercase tracking-wide"
                            style={{ color: Colors.success }}
                          >
                            Live
                          </span>
                        ) : null}
                      </div>
                      <div
                        className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs"
                        style={{ color: Colors.textSecondary }}
                      >
                        <span>{p.city || '—'}</span>
                        <span>·</span>
                        <span>{p.slide_count || 0} slides</span>
                        {p.used_llm ? (
                          <span
                            className="px-1 rounded text-[10px] font-semibold"
                            style={{ backgroundColor: Colors.accent, color: Colors.textDark }}
                          >
                            AI
                          </span>
                        ) : null}
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      {isStaffSocial && brandingBreweryId ? (
        <StaffBreweryBrandingPanel
          breweryId={brandingBreweryId}
          branding={
            staffBranding && staffBranding.breweryId === brandingBreweryId
              ? staffBranding
              : null
          }
          onSaved={(next) => onStaffBrandingSaved?.(next)}
          toast={toast}
        />
      ) : (
      <BrandSettingsPanel
        open={brandOpen}
        onToggle={() => setBrandOpen((o) => !o)}
        brand={brand}
        saving={savingBrand}
        onSave={async (next) => {
          if (!brand || savingBrand) return
          setSavingBrand(true)
          try {
            const supabase = getSupabaseBrowser()
            const { error } = await supabase
              .from('brand_profiles')
              .update({
                colors: next.colors,
                fonts: next.fonts,
                logo_url: next.logo_url,
                logo_light_url: next.logo_light_url,
                app_image_url: next.app_image_url,
                handle: next.handle,
                cta_text: next.cta_text,
              })
              .eq('id', brand.id)
            if (error) {
              toast('error', error.message)
              return
            }
            setBrand(next)
            toast('success', 'Brand settings saved')
          } finally {
            setSavingBrand(false)
          }
        }}
        toast={toast}
      />
      )}

      {lightboxUrl ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: Colors.overlayDark }}
          onClick={() => setLightboxUrl(null)}
          role="dialog"
          aria-modal
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightboxUrl}
            alt="Slide preview"
            className="max-h-[90vh] max-w-[90vw] rounded shadow-lg"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      ) : null}

      {publishConfirm && selected ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: Colors.overlayDark }}
          role="dialog"
          aria-modal
        >
          <div
            className="w-full max-w-md rounded-lg border p-4 space-y-3"
            style={{ backgroundColor: Colors.surface, borderColor: Colors.dividerLight }}
          >
            <h3
              className="text-lg font-bold"
              style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
            >
              Publish to Instagram?
            </h3>
            {selected.image_urls[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={selected.image_urls[0]}
                alt="First slide"
                className="w-40 aspect-[4/5] object-cover rounded border mx-auto"
                style={{ borderColor: Colors.dividerLight }}
              />
            ) : null}
            <p
              className="text-sm whitespace-pre-wrap max-h-40 overflow-y-auto"
              style={{ color: Colors.textDark }}
            >
              {caption || selected.caption || '(no caption)'}
            </p>
            <p className="text-sm font-medium" style={{ color: Colors.error }}>
              This posts publicly to @hoppenings and can&apos;t be undone.
            </p>
            <div className="flex gap-2 justify-end">
              <AdminButton
                variant="cancel"
                disabled={publishing}
                onClick={() => setPublishConfirm(false)}
              >
                Cancel
              </AdminButton>
              <AdminButton
                variant="save"
                loading={publishing}
                disabled={publishing}
                onClick={() => void handlePublish()}
              >
                Publish
              </AdminButton>
            </div>
          </div>
        </div>
      ) : null}

    </section>
  )
}

function ItemTypeSection({
  title,
  section,
  periodDates,
  isPublished,
  editingItemId,
  setEditingItemId,
  onMove,
  onToggleIncluded,
  onToggleFeatured,
  onUpdate,
}: {
  title: string
  section: ReturnType<typeof sectionItems>
  periodDates: string[]
  isPublished: boolean
  editingItemId: string | null
  setEditingItemId: (id: string | null) => void
  onMove: (id: string, dir: -1 | 1) => void
  onToggleIncluded: (id: string) => void
  onToggleFeatured: (id: string) => void
  onUpdate: (
    id: string,
    patch: Partial<
      Pick<
        SocialPostItem,
        | 'title_override'
        | 'time_override'
        | 'brewery_override'
        | 'short_description'
        | 'description_override'
      >
    >
  ) => void
}) {
  if (section.ofType.length === 0) return null
  const includedCount = section.included.length
  const multiDay = periodDates.length > 1
  const dayGroups = multiDay
    ? groupSocialItemsByDay(section.ordered, periodDates)
    : [{ date: '', items: section.ordered }]

  return (
    <div>
      <h4
        className="text-sm font-semibold mb-2"
        style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
      >
        {title} · {section.ofType.length} ({includedCount} included)
      </h4>
      <div className="overflow-x-auto rounded border" style={{ borderColor: Colors.dividerLight }}>
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead>
            <tr style={{ backgroundColor: Colors.surfaceLight }}>
              {['', 'Incl.', '★', 'Time', 'Title', 'Details', ''].map((h, i) => (
                <th
                  key={`${h}-${i}`}
                  className="px-2 py-2 font-semibold text-xs"
                  style={{ color: Colors.textDark }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dayGroups.map((group) => (
              <Fragment key={group.date || 'all'}>
                {group.date && multiDay ? (
                  <tr style={{ backgroundColor: Colors.surfaceLight }}>
                    <td
                      colSpan={7}
                      className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wide"
                      style={{ color: Colors.primaryDark }}
                    >
                      {draftDayHeaderLabel(group.date)}
                    </td>
                  </tr>
                ) : null}
                {group.items.map((item) => {
                  const editing = editingItemId === item.id
                  const grey = !item.included
                  const cost = itemCostBadge(item)
                  const type = itemTypeOf(item)
                  return (
                    <tr
                      key={item.id}
                      className="border-t align-top"
                      style={{ borderColor: Colors.dividerLight, opacity: grey ? 0.55 : 1 }}
                    >
                      <td className="px-2 py-2 whitespace-nowrap">
                        {!isPublished ? (
                          <div className="flex flex-col gap-0.5">
                            <button
                              type="button"
                              className="text-xs"
                              onClick={() => onMove(item.id, -1)}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              className="text-xs"
                              onClick={() => onMove(item.id, 1)}
                            >
                              ↓
                            </button>
                          </div>
                        ) : null}
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="checkbox"
                          checked={item.included}
                          disabled={isPublished}
                          onChange={() => onToggleIncluded(item.id)}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <button
                          type="button"
                          disabled={isPublished}
                          onClick={() => onToggleFeatured(item.id)}
                          className="text-base leading-none"
                          style={{ color: item.featured ? Colors.accent : Colors.textMuted }}
                          aria-label={item.featured ? 'Unfeature' : 'Feature'}
                        >
                          ★
                        </button>
                      </td>
                      <td
                        className="px-2 py-2 whitespace-nowrap"
                        style={{ color: Colors.textDark }}
                      >
                        {type === 'release' && !item.time_override ? (
                          <span
                            className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded"
                            style={{ backgroundColor: Colors.accent, color: Colors.textDark }}
                          >
                            New
                          </span>
                        ) : (
                          itemTimeLabel(item)
                        )}
                      </td>
                      <td className="px-2 py-2" style={{ color: Colors.textDark }}>
                        <div className="font-medium">{itemTitle(item)}</div>
                      </td>
                      <td className="px-2 py-2" style={{ color: Colors.textSecondary }}>
                        <div>
                          {itemSecondLine(item)}
                          {cost ? (
                            <span
                              className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded"
                              style={{
                                backgroundColor: Colors.surfaceLight,
                                color: Colors.textDark,
                              }}
                            >
                              {cost}
                            </span>
                          ) : null}
                        </div>
                        {(type === 'event' || type === 'deal') && item.short_description ? (
                          <div className="text-xs mt-0.5" style={{ color: Colors.textMuted }}>
                            {item.short_description}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-2 py-2">
                        {!isPublished ? (
                          <AdminButton
                            variant="edit"
                            onClick={() => setEditingItemId(editing ? null : item.id)}
                          >
                            {editing ? 'Close' : 'Edit'}
                          </AdminButton>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {(() => {
        const editingItem = section.ordered.find((i) => i.id === editingItemId)
        if (!editingItem) return null
        return (
          <ItemOverrideEditor
            item={editingItem}
            disabled={isPublished}
            onChange={(patch) => onUpdate(editingItem.id, patch)}
          />
        )
      })()}
    </div>
  )
}

function ItemOverrideEditor({
  item,
  disabled,
  onChange,
}: {
  item: SocialPostItem
  disabled: boolean
  onChange: (
    patch: Partial<
      Pick<
        SocialPostItem,
        'title_override' | 'time_override' | 'brewery_override' | 'short_description'
      >
    >
  ) => void
}) {
  const type = itemTypeOf(item)
  const showShort = type === 'event' || type === 'deal'
  const shortVal = item.short_description ?? ''

  return (
    <div
      className="mt-3 rounded border p-3 space-y-2"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surfaceLight }}
    >
      <p className="text-xs font-semibold" style={{ color: Colors.textDark }}>
        Overrides · {ITEM_TYPE_LABEL[type]} · {itemTitle(item)}
      </p>
      {(
        [
          ['title_override', 'Title', itemTitlePlaceholder(item)],
          ['time_override', 'Time', itemTimePlaceholder(item)],
          ['brewery_override', 'Brewery', itemBreweryPlaceholder(item)],
        ] as const
      ).map(([key, label, placeholder]) => (
        <div key={key}>
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs" style={{ color: Colors.textSecondary }}>
              {label}
            </label>
            {item[key] != null ? (
              <button
                type="button"
                disabled={disabled}
                className="text-[11px] underline"
                style={{ color: Colors.textMuted }}
                onClick={() => onChange({ [key]: null })}
              >
                reset
              </button>
            ) : null}
          </div>
          <input
            type="text"
            disabled={disabled}
            value={item[key] ?? ''}
            placeholder={placeholder}
            onChange={(e) =>
              onChange({ [key]: e.target.value.trim() ? e.target.value : null })
            }
            className="w-full px-2 py-1.5 border rounded text-sm"
            style={inputStyle}
          />
        </div>
      ))}
      {showShort ? (
        <div>
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs" style={{ color: Colors.textSecondary }}>
              Short description
            </label>
          </div>
          <input
            type="text"
            disabled={disabled}
            value={shortVal}
            onChange={(e) =>
              onChange({
                short_description: e.target.value.trim() ? e.target.value : null,
              })
            }
            className="w-full px-2 py-1.5 border rounded text-sm"
            style={inputStyle}
            placeholder="One-line blurb for lineup slides"
          />
          <p
            className="text-[11px] mt-0.5 text-right"
            style={{
              color: shortVal.length > SHORT_DESC_LIMIT ? Colors.warning : Colors.textMuted,
            }}
          >
            {shortVal.length} / ~{SHORT_DESC_LIMIT}
          </p>
        </div>
      ) : null}
    </div>
  )
}

const COLOR_KEYS: (keyof BrandColors)[] = [
  'primary',
  'primary_dark',
  'accent',
  'cream',
  'tan',
  'charcoal',
  'text_primary',
  'text_secondary',
  'border',
]

const FONT_SLOTS: { key: keyof BrandFonts; label: string }[] = [
  { key: 'display', label: 'Display (Fjalla One)' },
  { key: 'body_400', label: 'Body regular' },
  { key: 'body_600', label: 'Body semibold' },
  { key: 'body_700', label: 'Body bold' },
]

function BrandSettingsPanel({
  open,
  onToggle,
  brand,
  saving,
  onSave,
  toast,
}: {
  open: boolean
  onToggle: () => void
  brand: BrandProfile | null
  saving: boolean
  onSave: (next: BrandProfile) => Promise<void>
  toast: (kind: SocialToast['kind'], message: string) => void
}) {
  const [draft, setDraft] = useState<BrandProfile | null>(brand)
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null)

  useEffect(() => {
    setDraft(brand)
  }, [brand])

  if (!draft) {
    return (
      <div className="rounded-lg border p-4" style={{ borderColor: Colors.dividerLight }}>
        <p className="text-sm" style={{ color: Colors.textSecondary }}>
          Brand profile not loaded yet.
        </p>
      </div>
    )
  }

  async function uploadAsset(
    file: File,
    path: string,
    slot: string
  ): Promise<string | null> {
    setUploadingSlot(slot)
    try {
      const supabase = getSupabaseBrowser()
      const { error } = await supabase.storage.from('brand-assets').upload(path, file, {
        upsert: false,
        contentType: file.type || undefined,
      })
      if (error) {
        toast('error', error.message)
        return null
      }
      const { data } = supabase.storage.from('brand-assets').getPublicUrl(path)
      return data.publicUrl
    } finally {
      setUploadingSlot(null)
    }
  }

  return (
    <div
      className="rounded-lg border"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center justify-between px-4 py-3 text-left"
      >
        <span
          className="font-semibold"
          style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          Brand settings
        </span>
        <span className="text-sm" style={{ color: Colors.textSecondary }}>
          {open ? 'Hide' : 'Show'}
        </span>
      </button>
      {open ? (
        <div className="px-4 pb-4 space-y-4 border-t" style={{ borderColor: Colors.dividerLight }}>
          <p className="text-xs pt-3" style={{ color: Colors.textMuted }}>
            Changes apply on the next render.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {COLOR_KEYS.map((key) => (
              <label key={key} className="text-xs space-y-1" style={{ color: Colors.textSecondary }}>
                <span className="block font-medium">{key}</span>
                <input
                  type="color"
                  value={draft.colors[key] || '#000000'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      colors: { ...draft.colors, [key]: e.target.value },
                    })
                  }
                  className="h-9 w-full cursor-pointer rounded border"
                  style={{ borderColor: Colors.dividerLight }}
                />
              </label>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs space-y-1" style={{ color: Colors.textSecondary }}>
              <span className="block font-medium">Handle</span>
              <input
                type="text"
                value={draft.handle}
                onChange={(e) => setDraft({ ...draft, handle: e.target.value })}
                className="w-full px-3 py-2 border rounded text-sm"
                style={inputStyle}
              />
            </label>
            <label className="text-xs space-y-1" style={{ color: Colors.textSecondary }}>
              <span className="block font-medium">CTA text</span>
              <input
                type="text"
                value={draft.cta_text}
                onChange={(e) => setDraft({ ...draft, cta_text: e.target.value })}
                className="w-full px-3 py-2 border rounded text-sm"
                style={inputStyle}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {FONT_SLOTS.map(({ key, label }) => (
              <div key={key} className="space-y-1">
                <p className="text-xs font-medium" style={{ color: Colors.textSecondary }}>
                  {label}
                </p>
                <p className="text-[11px]" style={{ color: Colors.textMuted }}>
                  {draft.fonts[key] ? 'Custom font set' : 'using default'}
                </p>
                <input
                  type="file"
                  accept=".ttf,.otf,.woff"
                  disabled={uploadingSlot === key}
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (!file) return
                    const name = file.name.toLowerCase()
                    if (name.endsWith('.woff2')) {
                      toast('error', "the renderer can't read .woff2")
                      return
                    }
                    if (!/\.(ttf|otf|woff)$/.test(name)) {
                      toast('error', 'Fonts must be .ttf, .otf, or .woff')
                      return
                    }
                    const ext = name.split('.').pop() || 'ttf'
                    const url = await uploadAsset(
                      file,
                      `fonts/${key}-${Date.now()}.${ext}`,
                      key
                    )
                    if (url) {
                      setDraft({
                        ...draft,
                        fonts: { ...draft.fonts, [key]: url },
                      })
                    }
                  }}
                  className="text-xs"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                ['logo_url', 'Logo on dark'],
                ['logo_light_url', 'Logo on light'],
              ] as const
            ).map(([field, label]) => (
              <div key={field} className="space-y-1">
                <p className="text-xs font-medium" style={{ color: Colors.textSecondary }}>
                  {label}
                </p>
                {draft[field] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={draft[field]!} alt="" className="h-10 object-contain" />
                ) : (
                  <p className="text-[11px]" style={{ color: Colors.textMuted }}>
                    Empty = text wordmark
                  </p>
                )}
                <input
                  type="file"
                  accept=".png,.svg,image/png,image/svg+xml"
                  disabled={uploadingSlot === field}
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (!file) return
                    const t = (file.type || '').toLowerCase()
                    const n = file.name.toLowerCase()
                    if (
                      t !== 'image/png' &&
                      t !== 'image/svg+xml' &&
                      !n.endsWith('.png') &&
                      !n.endsWith('.svg')
                    ) {
                      toast('error', 'Logos must be PNG or SVG')
                      return
                    }
                    const ext = n.endsWith('.svg') ? 'svg' : 'png'
                    const url = await uploadAsset(
                      file,
                      `logos/${field}-${Date.now()}.${ext}`,
                      field
                    )
                    if (url) setDraft({ ...draft, [field]: url })
                  }}
                  className="text-xs"
                />
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium" style={{ color: Colors.textSecondary }}>
              App mockup (last slide)
            </p>
            <p className="text-[11px]" style={{ color: Colors.textMuted }}>
              PNG (keeps transparency) or JPEG · ideally ~600×1100 · under 1 MB. Always uploads under
              a new file name.
            </p>
            {draft.app_image_url ? (
              <div className="flex items-start gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={draft.app_image_url}
                  alt="App mockup"
                  className="h-40 w-auto object-contain rounded border"
                  style={{ borderColor: Colors.dividerLight }}
                />
                <AdminButton
                  variant="delete"
                  disabled={saving}
                  onClick={() => setDraft({ ...draft, app_image_url: null })}
                >
                  Remove
                </AdminButton>
              </div>
            ) : (
              <p className="text-[11px]" style={{ color: Colors.textMuted }}>
                Empty = text-only last slide
              </p>
            )}
            <input
              type="file"
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              disabled={uploadingSlot === 'app_image'}
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                if (file.size > APP_MOCKUP_MAX_BYTES) {
                  toast('error', 'App mockup should be under 1 MB')
                  return
                }
                const t = (file.type || '').toLowerCase()
                const n = file.name.toLowerCase()
                if (
                  t !== 'image/png' &&
                  t !== 'image/jpeg' &&
                  t !== 'image/jpg' &&
                  !/\.(png|jpe?g)$/.test(n)
                ) {
                  toast('error', 'App mockup must be PNG or JPEG')
                  return
                }
                const ext = n.endsWith('.png') || t === 'image/png' ? 'png' : 'jpg'
                const url = await uploadAsset(
                  file,
                  `app-mockup-${Date.now()}.${ext}`,
                  'app_image'
                )
                if (url) setDraft({ ...draft, app_image_url: url })
              }}
              className="text-xs"
            />
          </div>

          <AdminButton
            variant="save"
            loading={saving}
            disabled={saving}
            onClick={() => void onSave(draft)}
          >
            Save brand
          </AdminButton>
        </div>
      ) : null}
    </div>
  )
}
