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
import type { Brand } from '@/components/reels/shared/templates'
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

/** Match PostReelPanel / reel slide safe band: top 10% · bottom 21.9% · right 13%. */
function MetaSafeZoneOverlay() {
  return (
    <div
      className="pointer-events-none absolute inset-0"
      aria-hidden
      style={{
        background: `
          linear-gradient(to bottom, rgba(248,199,1,0.25) 0, rgba(248,199,1,0.25) 10%, transparent 10%),
          linear-gradient(to top, rgba(248,199,1,0.28) 0, rgba(248,199,1,0.28) 21.9%, transparent 21.9%),
          linear-gradient(to left, rgba(248,199,1,0.22) 0, rgba(248,199,1,0.22) 13%, transparent 13%)
        `,
      }}
    />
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
    <div className="space-y-3 w-[300px] shrink-0">
      <div className="min-h-[52px]">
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

      <div className="relative w-full">
        <div
          className="relative w-full rounded border overflow-hidden"
          style={{
            aspectRatio: '9 / 16',
            borderColor: Colors.dividerLight,
            backgroundColor: Colors.surfaceDark,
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
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
              }}
              controls
              loop
              autoPlay
              initiallyMuted
            />
          ) : (
            <div
              className="absolute inset-0 flex items-center justify-center text-sm"
              style={{ color: Colors.textMuted }}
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

  const [city, setCity] = useState(defaultCity)
  const [brand, setBrand] = useState<BrandProfile | null>(null)
  const [loadingBrand, setLoadingBrand] = useState(true)
  const [preparing, setPreparing] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [baseBrand, setBaseBrand] = useState<Brand | null>(null)
  const [tapSpecs, setTapSpecs] = useState<ReelSpec[] | null>(null)
  const [appSpecs, setAppSpecs] = useState<ReelSpec[] | null>(null)
  const [showSafeZones, setShowSafeZones] = useState(true)
  const [toasts, setToasts] = useState<SocialToast[]>([])
  const toastSeq = useRef(0)

  const { exportMp4, exporting, progress, error, label, isSafari } = useExportReelMp4()
  const safari = isSafari || isSafariBrowser()

  useEffect(() => {
    if (!cityOptions.includes(city)) setCity(defaultCity)
  }, [cityOptions, defaultCity, city])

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

  const tapProps: DailyReelProps | null = useMemo(() => {
    if (!baseBrand || !tapSpecs) return null
    return { specs: tapSpecs, brand: baseBrand }
  }, [baseBrand, tapSpecs])

  const appProps: DailyReelProps | null = useMemo(() => {
    if (!baseBrand || !appSpecs) return null
    return { specs: appSpecs, brand: baseBrand }
  }, [baseBrand, appSpecs])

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
          Preview and download Meta Reels/Stories ads (9:16 MP4).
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

      <div className="flex flex-wrap gap-6 items-start">
        <div
          className="rounded-lg border p-4"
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
        </div>

        <div
          className="rounded-lg border p-4"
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
        </div>
      </div>
    </div>
  )
}
