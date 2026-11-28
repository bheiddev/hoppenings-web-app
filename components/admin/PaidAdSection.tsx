'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { Colors } from '@/lib/colors'
import { AdminButton, AdminSpinner } from '@/components/breweriesEventsAdminButtons'
import {
  DailyReel,
  FPS,
  REEL_HEIGHT,
  REEL_WIDTH,
  reelDuration,
  type DailyReelProps,
} from '@/components/reels/DailyReel'
import { brandFromRow, prepareSpecs } from '@/components/reels/prepare'
import { useExportReelMp4 } from '@/components/reels/useBuildReel'
import type { ReelSpec } from '@/components/reels/SlideScene'
import {
  APP_PROMO_PARAM_META,
  DEFAULT_APP_PROMO_LAYOUT,
  DEFAULT_TAP_TRACKER_LAYOUT,
  TAP_TRACKER_PARAM_META,
  type AppPromoLayout,
  type Brand,
  type TapTrackerLayout,
} from '@/components/reels/shared/templates'
import { SocialToasts, type SocialToast } from '@/components/admin/social/SocialToasts'
import { getSupabaseBrowser } from '@/lib/supabaseBrowser'
import {
  DEFAULT_BRAND_COLORS,
  SOCIAL_CITIES_FALLBACK,
  type BrandColors,
  type BrandFonts,
  type BrandProfile,
} from '@/lib/socialAdmin'

const Player = dynamic(
  () => import('@remotion/player').then((m) => m.Player),
  { ssr: false, loading: () => <div style={{ color: Colors.textMuted }}>Loading preview…</div> }
)

const STORAGE_KEY = 'hoppenings.paidAd.layout.v1'

type PromoVariant = 'tap_tracker' | 'app'

const AD_META: Record<
  PromoVariant,
  { title: string; subtitle: string; fileSlug: string }
> = {
  tap_tracker: {
    title: 'Come back. Earn free beer.',
    subtitle: 'Tap tracker promo',
    fileSlug: 'tap-tracker',
  },
  app: {
    title: 'The brewery scene in your pocket',
    subtitle: 'App promo',
    fileSlug: 'app',
  },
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

function isSafariBrowser() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  return /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg/i.test(ua)
}

function todayStamp() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}${m}${day}`
}

function paidAdFilename(variant: PromoVariant) {
  return `paid-ad-${AD_META[variant].fileSlug}-${todayStamp()}.mp4`
}

function promoSpec(
  variant: PromoVariant,
  city: string,
  brand: BrandProfile | null
): ReelSpec {
  return {
    kind: 'promo',
    variant,
    city,
    cta: brand?.cta_text || 'Get the app · Link in bio',
    handle: brand?.handle || '@hoppenings',
  }
}

function loadStoredLayouts(): {
  tap: TapTrackerLayout
  app: AppPromoLayout
} {
  if (typeof window === 'undefined') {
    return { tap: { ...DEFAULT_TAP_TRACKER_LAYOUT }, app: { ...DEFAULT_APP_PROMO_LAYOUT } }
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { tap: { ...DEFAULT_TAP_TRACKER_LAYOUT }, app: { ...DEFAULT_APP_PROMO_LAYOUT } }
    const parsed = JSON.parse(raw) as {
      tap?: Partial<TapTrackerLayout>
      app?: Partial<AppPromoLayout>
    }
    return {
      tap: { ...DEFAULT_TAP_TRACKER_LAYOUT, ...(parsed.tap ?? {}) },
      app: { ...DEFAULT_APP_PROMO_LAYOUT, ...(parsed.app ?? {}) },
    }
  } catch {
    return { tap: { ...DEFAULT_TAP_TRACKER_LAYOUT }, app: { ...DEFAULT_APP_PROMO_LAYOUT } }
  }
}

/** Meta Reels/Stories: keep key UI out of top ~14%, bottom ~35%, sides ~6%. */
function MetaSafeZoneOverlay() {
  return (
    <div
      className="pointer-events-none absolute inset-0"
      aria-hidden
      style={{
        background: `
          linear-gradient(to bottom, rgba(248,199,1,0.28) 0, rgba(248,199,1,0.28) 14%, transparent 14%),
          linear-gradient(to top, rgba(248,199,1,0.32) 0, rgba(248,199,1,0.32) 35%, transparent 35%),
          linear-gradient(to right, rgba(248,199,1,0.22) 0, rgba(248,199,1,0.22) 6%, transparent 6%),
          linear-gradient(to left, rgba(248,199,1,0.22) 0, rgba(248,199,1,0.22) 6%, transparent 6%)
        `,
      }}
    />
  )
}

function ParamSlider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (n: number) => void
}) {
  return (
    <label className="flex flex-col gap-1 text-xs min-w-0" style={{ color: Colors.textSecondary }}>
      <span className="flex items-start justify-between gap-2">
        <span className="leading-snug flex-1 min-w-0">{label}</span>
        <input
          type="number"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-[5rem] shrink-0 rounded border px-1 py-0.5 text-right text-xs"
          style={{
            borderColor: Colors.dividerLight,
            color: Colors.textDark,
            backgroundColor: Colors.surface,
          }}
        />
      </span>
      <input
        type="range"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full"
      />
    </label>
  )
}

function TapLayoutControls({
  layout,
  onChange,
  onReset,
}: {
  layout: TapTrackerLayout
  onChange: <K extends keyof TapTrackerLayout>(key: K, value: TapTrackerLayout[K]) => void
  onReset: () => void
}) {
  const keys = Object.keys(TAP_TRACKER_PARAM_META) as (keyof TapTrackerLayout)[]
  return (
    <div className="space-y-3 min-w-0 flex-1">
      <div className="flex items-center justify-between gap-2">
        <h3
          className="text-sm font-semibold"
          style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          Layout
        </h3>
        <AdminButton variant="cancel" onClick={onReset}>
          Reset defaults
        </AdminButton>
      </div>
      <p className="text-xs" style={{ color: Colors.textMuted }}>
        Live tweaks · saved in this browser
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 max-h-[560px] overflow-y-auto pr-1">
        {keys.map((key) => {
          const meta = TAP_TRACKER_PARAM_META[key]
          return (
            <ParamSlider
              key={key}
              label={meta.label}
              value={layout[key]}
              min={meta.min}
              max={meta.max}
              step={meta.step ?? 1}
              onChange={(n) => onChange(key, n)}
            />
          )
        })}
      </div>
    </div>
  )
}

function AppLayoutControls({
  layout,
  onChange,
  onReset,
}: {
  layout: AppPromoLayout
  onChange: <K extends keyof AppPromoLayout>(key: K, value: AppPromoLayout[K]) => void
  onReset: () => void
}) {
  const keys = Object.keys(APP_PROMO_PARAM_META) as (keyof AppPromoLayout)[]
  return (
    <div className="space-y-3 min-w-0 flex-1">
      <div className="flex items-center justify-between gap-2">
        <h3
          className="text-sm font-semibold"
          style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          Layout
        </h3>
        <AdminButton variant="cancel" onClick={onReset}>
          Reset defaults
        </AdminButton>
      </div>
      <p className="text-xs" style={{ color: Colors.textMuted }}>
        Live tweaks · saved in this browser
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 max-h-[560px] overflow-y-auto pr-1">
        {keys.map((key) => {
          const meta = APP_PROMO_PARAM_META[key]
          return (
            <ParamSlider
              key={key}
              label={meta.label}
              value={layout[key]}
              min={meta.min}
              max={meta.max}
              step={meta.step ?? 1}
              onChange={(n) => onChange(key, n)}
            />
          )
        })}
      </div>
    </div>
  )
}

function AdPreviewCard({
  variant,
  props,
  preparing,
  showSafeZones,
  exporting,
  exportDisabled,
  onDownload,
}: {
  variant: PromoVariant
  props: DailyReelProps | null
  preparing: boolean
  showSafeZones: boolean
  exporting: boolean
  exportDisabled: boolean
  onDownload: () => void
}) {
  const meta = AD_META[variant]
  const durationInFrames = props ? reelDuration(props) : FPS

  return (
    <div className="space-y-3 min-w-0 w-full max-w-[320px] shrink-0">
      <div>
        <h3
          className="text-sm font-semibold"
          style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          {meta.title}
        </h3>
        <p className="text-xs mt-1" style={{ color: Colors.textMuted }}>
          {meta.subtitle} · 1080×1920 · H.264 MP4
        </p>
      </div>

      <div className="relative w-full min-w-0">
        <div
          className="rounded border overflow-hidden"
          style={{
            borderColor: Colors.dividerLight,
            backgroundColor: Colors.surfaceDark,
            lineHeight: 0,
            contain: 'layout paint',
          }}
        >
          {props ? (
            <Player
              component={DailyReel as unknown as React.FC<Record<string, unknown>>}
              inputProps={props as unknown as Record<string, unknown>}
              durationInFrames={durationInFrames}
              compositionWidth={REEL_WIDTH}
              compositionHeight={REEL_HEIGHT}
              fps={FPS}
              style={{ width: '100%', maxWidth: '100%', overflow: 'hidden' }}
              controls
              loop
              autoPlay
              initiallyMuted
            />
          ) : (
            <div
              className="flex items-center justify-center text-sm"
              style={{ aspectRatio: '9 / 16', color: Colors.textMuted }}
            >
              {preparing ? 'Preparing…' : 'Load ads to preview'}
            </div>
          )}
        </div>
        {showSafeZones && props ? <MetaSafeZoneOverlay /> : null}
      </div>

      <AdminButton
        variant="add"
        loading={exporting}
        disabled={exportDisabled || !props}
        onClick={onDownload}
      >
        Download MP4
      </AdminButton>
    </div>
  )
}

export function PaidAdSection({ cities = [] }: { cities?: string[] }) {
  const cityOptions = useMemo(() => {
    const cleaned = cities.map((c) => c.trim()).filter(Boolean)
    return cleaned.length > 0 ? cleaned : [...SOCIAL_CITIES_FALLBACK]
  }, [cities])
  const defaultCity =
    cityOptions.find((c) => c.localeCompare('Colorado Springs', undefined, { sensitivity: 'base' }) === 0) ??
    cityOptions[0]

  const stored = useMemo(() => loadStoredLayouts(), [])
  const [city, setCity] = useState(defaultCity)
  const [brand, setBrand] = useState<BrandProfile | null>(null)
  const [loadingBrand, setLoadingBrand] = useState(true)
  const [preparing, setPreparing] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [baseBrand, setBaseBrand] = useState<Brand | null>(null)
  const [tapSpecs, setTapSpecs] = useState<ReelSpec[] | null>(null)
  const [appSpecs, setAppSpecs] = useState<ReelSpec[] | null>(null)
  const [tapLayout, setTapLayout] = useState<TapTrackerLayout>(stored.tap)
  const [appLayout, setAppLayout] = useState<AppPromoLayout>(stored.app)
  const [showSafeZones, setShowSafeZones] = useState(true)
  const [toasts, setToasts] = useState<SocialToast[]>([])
  const toastSeq = useRef(0)

  const { exportMp4, exporting, progress, error, label, isSafari } = useExportReelMp4()
  const safari = isSafari || isSafariBrowser()

  useEffect(() => {
    if (!cityOptions.includes(city)) setCity(defaultCity)
  }, [cityOptions, defaultCity, city])

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ tap: tapLayout, app: appLayout })
      )
    } catch {
      /* ignore quota */
    }
  }, [tapLayout, appLayout])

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

  const loadBrand = useCallback(async () => {
    setLoadingBrand(true)
    const supabase = getSupabaseBrowser()
    const { data, error: brandError } = await supabase
      .from('brand_profiles')
      .select('*')
      .eq('slug', 'hoppenings')
      .maybeSingle()
    if (brandError) {
      toast('error', brandError.message)
      setLoadingBrand(false)
      return
    }
    if (data) setBrand(normalizeBrand(data as Record<string, unknown>))
    setLoadingBrand(false)
  }, [toast])

  useEffect(() => {
    void loadBrand()
  }, [loadBrand])

  const brandWithLayout = useCallback(
    (base: Brand): Brand => ({
      ...base,
      promoLayout: {
        tap_tracker: tapLayout,
        app: appLayout,
      },
    }),
    [tapLayout, appLayout]
  )

  const tapProps: DailyReelProps | null = useMemo(() => {
    if (!baseBrand || !tapSpecs) return null
    return { specs: tapSpecs, brand: brandWithLayout(baseBrand) }
  }, [baseBrand, tapSpecs, brandWithLayout])

  const appProps: DailyReelProps | null = useMemo(() => {
    if (!baseBrand || !appSpecs) return null
    return { specs: appSpecs, brand: brandWithLayout(baseBrand) }
  }, [baseBrand, appSpecs, brandWithLayout])

  const handleLoadAds = useCallback(async () => {
    setPreparing(true)
    try {
      const brandObj = await brandFromRow(brand)
      const tapSpec = promoSpec('tap_tracker', city, brand)
      const appSpec = promoSpec('app', city, brand)
      const [nextTap, nextApp] = await Promise.all([
        prepareSpecs([tapSpec], brand, { demotePromos: false }),
        prepareSpecs([appSpec], brand, { demotePromos: false }),
      ])
      setBaseBrand(brandObj)
      setTapSpecs(nextTap)
      setAppSpecs(nextApp)
      setLoaded(true)
      toast('success', 'Paid ads loaded')
    } catch (err) {
      setBaseBrand(null)
      setTapSpecs(null)
      setAppSpecs(null)
      setLoaded(false)
      toast('error', err instanceof Error ? err.message : 'Failed to load ads')
    } finally {
      setPreparing(false)
    }
  }, [brand, city, toast])

  const handleDownload = useCallback(
    async (variant: PromoVariant) => {
      const props = variant === 'tap_tracker' ? tapProps : appProps
      if (!props) return
      try {
        await exportMp4(props, paidAdFilename(variant))
        toast('success', `Downloaded ${paidAdFilename(variant)}`)
      } catch (err) {
        toast('error', err instanceof Error ? err.message : 'Export failed')
      }
    },
    [tapProps, appProps, exportMp4, toast]
  )

  const handleExportBoth = useCallback(async () => {
    if (!tapProps || !appProps) return
    try {
      await exportMp4(tapProps, paidAdFilename('tap_tracker'))
      toast('success', `Downloaded ${paidAdFilename('tap_tracker')}`)
      await exportMp4(appProps, paidAdFilename('app'))
      toast('success', `Downloaded ${paidAdFilename('app')}`)
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Export failed')
    }
  }, [tapProps, appProps, exportMp4, toast])

  const exportBusy = exporting || preparing || safari

  return (
    <div className="space-y-6">
      <SocialToasts toasts={toasts} onDismiss={dismissToast} />

      <div>
        <h2
          className="text-xl font-semibold"
          style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          Paid Ad
        </h2>
        <p className="text-sm mt-1" style={{ color: Colors.textSecondary }}>
          Preview and download Meta Reels/Stories ads (9:16 MP4). Tweak every layout param live —
          changes apply to preview and MP4 export.
        </p>
      </div>

      <div
        className="rounded-lg border p-4 flex flex-wrap items-end gap-3"
        style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
      >
        <label className="flex flex-col gap-1 text-xs" style={{ color: Colors.textSecondary }}>
          City
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded border px-2 py-1.5 text-sm min-w-[180px]"
            style={{
              borderColor: Colors.dividerLight,
              color: Colors.textDark,
              backgroundColor: Colors.surface,
            }}
          >
            {cityOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <div className="text-xs" style={{ color: Colors.textMuted }}>
          {loadingBrand
            ? 'Loading brand…'
            : brand
              ? `${brand.handle} · ${brand.cta_text}`
              : 'No brand profile'}
        </div>

        <AdminButton
          variant="add"
          loading={preparing || loadingBrand}
          disabled={preparing || loadingBrand}
          onClick={() => void handleLoadAds()}
        >
          Load ads
        </AdminButton>

        <AdminButton
          variant="save"
          loading={exporting}
          disabled={exportBusy || !loaded || !tapProps || !appProps}
          onClick={() => void handleExportBoth()}
        >
          Export both
        </AdminButton>

        <label className="flex items-center gap-2 text-xs ml-auto" style={{ color: Colors.textSecondary }}>
          <input
            type="checkbox"
            checked={showSafeZones}
            onChange={(e) => setShowSafeZones(e.target.checked)}
          />
          Meta safe-zone overlay
        </label>
      </div>

      {safari ? (
        <div
          className="rounded border px-3 py-2 text-sm"
          style={{ borderColor: Colors.warning, backgroundColor: '#FFF8E7', color: '#856404' }}
        >
          Use Chrome or Firefox to export MP4s (Safari can&apos;t render CSS blur).
        </div>
      ) : null}

      {exporting ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm" style={{ color: Colors.textDark }}>
            <AdminSpinner /> Exporting {label ?? 'MP4'} · {progress}% · keep this tab open
          </div>
          <div
            className="h-2 w-full overflow-hidden rounded"
            style={{ backgroundColor: Colors.surfaceLight }}
          >
            <div
              className="h-full transition-all"
              style={{ width: `${progress}%`, backgroundColor: Colors.primaryDark }}
            />
          </div>
        </div>
      ) : null}

      {error ? (
        <div
          className="rounded border px-3 py-2 text-sm"
          style={{ borderColor: Colors.error, backgroundColor: '#FEE2E2', color: Colors.error }}
        >
          {error}
        </div>
      ) : null}

      <div className="space-y-6">
        <div
          className="rounded-lg border p-4 flex flex-col lg:flex-row gap-6 items-start"
          style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
        >
          <AdPreviewCard
            variant="tap_tracker"
            props={tapProps}
            preparing={preparing}
            showSafeZones={showSafeZones}
            exporting={exporting}
            exportDisabled={exportBusy}
            onDownload={() => void handleDownload('tap_tracker')}
          />
          <TapLayoutControls
            layout={tapLayout}
            onChange={(key, value) => setTapLayout((prev) => ({ ...prev, [key]: value }))}
            onReset={() => setTapLayout({ ...DEFAULT_TAP_TRACKER_LAYOUT })}
          />
        </div>

        <div
          className="rounded-lg border p-4 flex flex-col lg:flex-row gap-6 items-start"
          style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
        >
          <AdPreviewCard
            variant="app"
            props={appProps}
            preparing={preparing}
            showSafeZones={showSafeZones}
            exporting={exporting}
            exportDisabled={exportBusy}
            onDownload={() => void handleDownload('app')}
          />
          <AppLayoutControls
            layout={appLayout}
            onChange={(key, value) => setAppLayout((prev) => ({ ...prev, [key]: value }))}
            onReset={() => setAppLayout({ ...DEFAULT_APP_PROMO_LAYOUT })}
          />
        </div>
      </div>
    </div>
  )
}
