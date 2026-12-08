'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/components/auth/AuthProvider'
import { AdminHomeTopTabs, type AdminHomeTab } from '@/components/admin/AdminHomeTopTabs'
import { CouponsTapTrackersSection } from '@/components/admin/CouponsTapTrackersSection'
import { RegionAdminPanel } from '@/components/admin/RegionAdminPanel'
import { SeoAnalyticsSection } from '@/components/admin/SeoAnalyticsSection'
import { SocialSection } from '@/components/admin/SocialSection'
import { StaffBreweryLocationPicker } from '@/components/admin/StaffBreweryLocationPicker'
import { StaffMobileAnalyticsSection } from '@/components/admin/StaffMobileAnalyticsSection'
import { StaffPushSection } from '@/components/admin/StaffPushSection'
import { StaffThemeProvider, useStaffTheme } from '@/components/admin/StaffTheme'
import { getSupabaseBrowser } from '@/lib/supabaseBrowser'
import {
  loadStaffBreweryContextClient,
  setActiveStaffBreweryClient,
  type StaffBreweryOption,
} from '@/lib/auth/staffBreweryContext'
import {
  fetchStaffBreweryBranding,
  fetchStaffBreweryContent,
  fetchStaffCouponsTapTrackers,
  fetchStaffMobileAnalytics,
  fetchStaffSeoAnalytics,
} from '@/app/admin/staffActions'
import type { BreweryMobileAnalyticsResult } from '@/lib/ga4'
import type { SeoAnalyticsResult } from '@/lib/gsc'
import type { CouponsTapTrackersResult } from '@/lib/adminCouponsTapTrackers'
import { emptyCouponsTapTrackersResult } from '@/lib/adminCouponsTapTrackers'
import type { BreweryWithData } from '@/lib/breweriesEventsRegions'
import { generateBrewerySlug } from '@/lib/slug'
import type { SeoBreweryRef } from '@/lib/seoBreweryQueryMatches'
import {
  emptyBreweryAdminBranding,
  type BreweryAdminBranding,
} from '@/lib/breweryAdminBranding'

const BREWERY_STORAGE_KEY = 'hoppenings.staff.breweryId'

async function accessToken(): Promise<string | null> {
  const supabase = getSupabaseBrowser()
  const {
    data: { session },
  } = await supabase.auth.getSession()
  return session?.access_token ?? null
}

function StaffAdminShell({
  breweries,
  breweryId,
  onBreweryChange,
  selected,
  contentRows,
  contentError,
  mobile,
  seo,
  seoBrewery,
  coupons,
  loadingData,
  branding,
  onBrandingSaved,
}: {
  breweries: StaffBreweryOption[]
  breweryId: string | null
  onBreweryChange: (id: string) => void
  selected: StaffBreweryOption | null
  contentRows: BreweryWithData[]
  contentError: string | null
  mobile: BreweryMobileAnalyticsResult | null
  seo: (SeoAnalyticsResult & { note?: string }) | null
  seoBrewery: SeoBreweryRef | null
  coupons: CouponsTapTrackersResult | null
  loadingData: boolean
  branding: BreweryAdminBranding | null
  onBrandingSaved: (next: BreweryAdminBranding) => void
}) {
  const { colors, logoUrl } = useStaffTheme()

  const brandName = selected?.name ?? breweries[0]?.name ?? 'Brewery'
  const contentLabel =
    breweries.length > 1
      ? brandName
      : selected?.location?.trim()
        ? `${selected.name} · ${selected.location.trim()}`
        : brandName

  const locationPicker =
    breweries.length > 0 ? (
      <StaffBreweryLocationPicker
        breweries={breweries}
        value={breweryId}
        onChange={onBreweryChange}
      />
    ) : null

  const tabs: AdminHomeTab[] = [
    {
      id: 'content',
      label: 'Content',
      panel: contentError ? (
        <p className="text-sm" style={{ color: colors.error }}>
          {contentError}
        </p>
      ) : (
        <RegionAdminPanel
          regionBreweries={contentRows}
          regionLabel={contentLabel}
          sectionHeading={`${contentLabel} content`}
          hideAddBrewery
          hideTechnicalIds
          hideProposed
          hideDayOverview
        />
      ),
    },
    {
      id: 'mobile',
      label: 'Mobile App Analytics',
      panel: (
        <div className="space-y-4">
          {locationPicker}
          {loadingData ? (
            <p className="text-xs" style={{ color: colors.textMuted }}>
              Updating…
            </p>
          ) : null}
          <StaffMobileAnalyticsSection result={mobile} />
        </div>
      ),
    },
    {
      id: 'seo',
      label: 'Website Analytics',
      panel: (
        <div className="space-y-4">
          {locationPicker}
          {seoBrewery ? (
            <div className="space-y-3">
              {seo && 'note' in seo && seo.ok && seo.note ? (
                <p className="text-xs" style={{ color: colors.textMuted }}>
                  {seo.note}
                </p>
              ) : null}
              <SeoAnalyticsSection
                result={seo ?? { ok: false, error: 'Loading…' }}
                breweries={[seoBrewery]}
              />
            </div>
          ) : (
            <p className="text-sm" style={{ color: colors.textMuted }}>
              Select a location.
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'coupons-tap-trackers',
      label: 'Coupons & Tap Trackers',
      panel: (
        <div className="space-y-4">
          {locationPicker}
          <CouponsTapTrackersSection
            result={coupons ?? emptyCouponsTapTrackersResult(loadingData ? 'Loading…' : null)}
            staffMode
            lockedBreweryId={breweryId}
          />
        </div>
      ),
    },
    {
      id: 'social',
      label: 'Social',
      panel: selected ? (
        <SocialSection
          canPublishToInstagram={false}
          staffBreweryId={selected.id}
          staffBreweryName={selected.name}
          staffBreweries={breweries}
          onStaffBreweryChange={onBreweryChange}
          staffBranding={branding}
          onStaffBrandingSaved={onBrandingSaved}
        />
      ) : null,
    },
    {
      id: 'push-notifications',
      label: 'Push Notifications',
      panel: breweryId ? (
        <div className="space-y-4">
          {locationPicker}
          <StaffPushSection breweryId={breweryId} />
        </div>
      ) : null,
    },
  ]

  return (
    <div className="space-y-6" style={{ backgroundColor: colors.background }}>
      <header
        className="flex flex-wrap items-center gap-4 rounded-xl border px-4 py-4 sm:px-5"
        style={{
          borderColor: colors.divider,
          backgroundColor: colors.surface,
        }}
      >
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl}
            alt=""
            className="h-10 sm:h-12 w-auto max-w-[160px] object-contain"
          />
        ) : (
          <div
            className="h-10 w-10 sm:h-12 sm:w-12 rounded-lg flex items-center justify-center text-sm font-bold"
            style={{ backgroundColor: colors.primary, color: colors.onPrimary }}
            aria-hidden
          >
            {(selected?.name || 'H').trim().charAt(0).toUpperCase()}
          </div>
        )}
        <div className="min-w-0">
          <h1
            className="text-2xl sm:text-3xl font-bold truncate"
            style={{ color: colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            {brandName}
          </h1>
          <p className="text-sm mt-0.5" style={{ color: colors.textSecondary }}>
            Brewery Admin
          </p>
        </div>
      </header>

      <AdminHomeTopTabs tabs={tabs} defaultTabId="content" />
    </div>
  )
}

export function StaffAdminHome() {
  const { user, refreshProfile } = useAuth()
  const [breweries, setBreweries] = useState<StaffBreweryOption[]>([])
  const [breweryId, setBreweryId] = useState<string | null>(null)
  const [loadingContext, setLoadingContext] = useState(true)
  const [contextError, setContextError] = useState<string | null>(null)

  const [mobile, setMobile] = useState<BreweryMobileAnalyticsResult | null>(null)
  const [seo, setSeo] = useState<(SeoAnalyticsResult & { note?: string }) | null>(null)
  const [coupons, setCoupons] = useState<CouponsTapTrackersResult | null>(null)
  const [contentRows, setContentRows] = useState<BreweryWithData[]>([])
  const [contentError, setContentError] = useState<string | null>(null)
  const [loadingData, setLoadingData] = useState(false)
  const [branding, setBranding] = useState<BreweryAdminBranding | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!user?.id) return
      setLoadingContext(true)
      setContextError(null)
      try {
        const ctx = await loadStaffBreweryContextClient(user.id)
        if (cancelled) return
        setBreweries(ctx.breweries)
        let nextId: string | null = null
        try {
          const stored = sessionStorage.getItem(BREWERY_STORAGE_KEY)
          if (stored && ctx.breweries.some((b) => b.id === stored)) nextId = stored
        } catch {
          // ignore
        }
        if (!nextId) {
          nextId =
            ctx.breweries.find((b) => b.id === ctx.activeBreweryId)?.id ??
            ctx.breweries[0]?.id ??
            null
        }
        setBreweryId(nextId)
        if (ctx.breweries.length === 0) {
          setContextError('No brewery is assigned to your account yet. Contact Hoppenings to get set up.')
        }
      } catch (err) {
        if (!cancelled) {
          setContextError(err instanceof Error ? err.message : 'Failed to load your brewery access')
        }
      } finally {
        if (!cancelled) setLoadingContext(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [user?.id])

  const selected = useMemo(
    () => breweries.find((b) => b.id === breweryId) ?? null,
    [breweries, breweryId],
  )

  const seoBrewery: SeoBreweryRef | null = useMemo(() => {
    if (!selected) return null
    return {
      id: selected.id,
      name: selected.name,
      region: selected.region,
      latitude: null,
      longitude: null,
      slug: generateBrewerySlug(selected.name, selected.location, selected.id),
    }
  }, [selected])

  const loadContent = useCallback(async (ids: string[]) => {
    const token = await accessToken()
    if (!token) {
      setContentRows([])
      setContentError('Please sign in again')
      return
    }
    const content = await fetchStaffBreweryContent({
      accessToken: token,
      breweryIds: ids,
    })
    setContentRows(content.rows)
    setContentError(content.error)
  }, [])

  const reloadScopedData = useCallback(async (id: string) => {
    setLoadingData(true)
    const token = await accessToken()
    if (!token) {
      setMobile({ ok: false, error: 'Please sign in again' })
      setSeo({ ok: false, error: 'Please sign in again' })
      setCoupons(emptyCouponsTapTrackersResult('Please sign in again'))
      setBranding(emptyBreweryAdminBranding(id))
      setLoadingData(false)
      return
    }
    const [m, s, c, brand] = await Promise.all([
      fetchStaffMobileAnalytics({ accessToken: token, breweryId: id }),
      fetchStaffSeoAnalytics({ accessToken: token, breweryId: id }),
      fetchStaffCouponsTapTrackers({ accessToken: token, breweryId: id }),
      fetchStaffBreweryBranding({ accessToken: token, breweryId: id }),
    ])
    setMobile(m)
    setSeo(s)
    setCoupons(c)
    setBranding(brand.ok ? brand.branding : emptyBreweryAdminBranding(id))
    setLoadingData(false)
  }, [])

  useEffect(() => {
    if (breweries.length === 0) return
    void loadContent(breweries.map((b) => b.id))
  }, [breweries, loadContent])

  useEffect(() => {
    if (!breweryId) return
    void reloadScopedData(breweryId)
  }, [breweryId, reloadScopedData])

  async function onBreweryChange(nextId: string) {
    setBreweryId(nextId)
    try {
      sessionStorage.setItem(BREWERY_STORAGE_KEY, nextId)
    } catch {
      // ignore
    }
    await setActiveStaffBreweryClient(nextId)
    void refreshProfile()
  }

  if (loadingContext) {
    return (
      <p className="text-sm" style={{ color: '#665E5A' }}>
        Loading…
      </p>
    )
  }

  if (contextError && breweries.length === 0) {
    return (
      <div
        className="rounded-lg border p-6"
        style={{ borderColor: '#E5DFD6', backgroundColor: '#FFFFFF' }}
      >
        <h2
          className="text-xl font-bold"
          style={{ color: '#3A1515', fontFamily: 'var(--font-fjalla-one)' }}
        >
          Brewery Admin
        </h2>
        <p className="mt-2 text-sm" style={{ color: '#665E5A' }}>
          {contextError}
        </p>
      </div>
    )
  }

  return (
    <StaffThemeProvider branding={branding}>
      <StaffAdminShell
        breweries={breweries}
        breweryId={breweryId}
        onBreweryChange={(id) => void onBreweryChange(id)}
        selected={selected}
        contentRows={contentRows}
        contentError={contentError}
        mobile={mobile}
        seo={seo}
        seoBrewery={seoBrewery}
        coupons={coupons}
        loadingData={loadingData}
        branding={branding}
        onBrandingSaved={setBranding}
      />
    </StaffThemeProvider>
  )
}
