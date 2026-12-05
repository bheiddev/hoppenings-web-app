/**
 * Tunable layout knobs for Paid Ad / promo templates.
 * Defaults match the current hard-coded template values; Paid Ad UI overrides live.
 */

export type TapTrackerLayout = {
  topPad: number
  sidePad: number
  bottomPad: number
  colGap: number
  /** Placeholder brewery tile size (1×4 carousel) — used when no demo video. */
  logoTile: number
  logoGap: number
  logoRadius: number
  /** Marquee speed in px per frame (~0.35 is slow). */
  carouselSpeed: number
  /** Screen-recording phone width when demo video is present. */
  demoPhoneW: number
  titleSize: number
  titleLineGap: number
  stepsAfterTitle: number
  stepPadY: number
  stepNumSize: number
  stepTitleSize: number
  stepBodySize: number
  stepBodyGap: number
  logosTitleSize: number
  logosTitleGap: number
  ctaH: number
  ctaFontSize: number
  ctaPadY: number
  ctaPadX: number
}

export type AppPromoLayout = {
  topPad: number
  sidePad: number
  bottomPad: number
  /** Extra space above CTA for the “Free on iPhone…” line. */
  bottomExtra: number
  colGap: number
  phoneW: number
  titleSize: number
  titleLineGap: number
  featuresAfterTitle: number
  featurePadY: number
  featureNumSize: number
  featureTitleSize: number
  featureBodySize: number
  featureBodyGap: number
  ctaH: number
  ctaFontSize: number
  subCtaGap: number
  subCtaSize: number
}

/** Match reel slide safe band (1080×1920): top 10% · bottom ~21.9%. */
export const REEL_SAFE_TOP = 192
export const REEL_SAFE_BOTTOM = 420

export const DEFAULT_TAP_TRACKER_LAYOUT: TapTrackerLayout = {
  topPad: REEL_SAFE_TOP,
  sidePad: 72,
  bottomPad: REEL_SAFE_BOTTOM,
  colGap: 36,
  logoTile: 96,
  logoGap: 12,
  logoRadius: 16,
  carouselSpeed: 0.35,
  demoPhoneW: 340,
  titleSize: 68,
  titleLineGap: 14,
  stepsAfterTitle: 56,
  stepPadY: 28,
  stepNumSize: 34,
  stepTitleSize: 38,
  stepBodySize: 28,
  stepBodyGap: 12,
  logosTitleSize: 26,
  logosTitleGap: 14,
  ctaH: 96,
  ctaFontSize: 32,
  ctaPadY: 28,
  ctaPadX: 36,
}

export const DEFAULT_APP_PROMO_LAYOUT: AppPromoLayout = {
  topPad: REEL_SAFE_TOP,
  sidePad: 72,
  bottomPad: REEL_SAFE_BOTTOM,
  bottomExtra: 48,
  colGap: 40,
  phoneW: 340,
  titleSize: 64,
  titleLineGap: 14,
  featuresAfterTitle: 48,
  featurePadY: 28,
  featureNumSize: 34,
  featureTitleSize: 38,
  featureBodySize: 28,
  featureBodyGap: 12,
  ctaH: 96,
  ctaFontSize: 32,
  subCtaGap: 20,
  subCtaSize: 22,
}

export type PromoLayoutOverrides = {
  tap_tracker?: Partial<TapTrackerLayout>
  app?: Partial<AppPromoLayout>
}

export function resolveTapTrackerLayout(
  overrides?: Partial<TapTrackerLayout> | null
): TapTrackerLayout {
  return { ...DEFAULT_TAP_TRACKER_LAYOUT, ...(overrides ?? {}) }
}

export function resolveAppPromoLayout(
  overrides?: Partial<AppPromoLayout> | null
): AppPromoLayout {
  return { ...DEFAULT_APP_PROMO_LAYOUT, ...(overrides ?? {}) }
}
