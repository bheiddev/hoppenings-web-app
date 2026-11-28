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

export const DEFAULT_TAP_TRACKER_LAYOUT: TapTrackerLayout = {
  topPad: 16,
  sidePad: 72,
  bottomPad: 56,
  colGap: 28,
  logoTile: 96,
  logoGap: 12,
  logoRadius: 16,
  carouselSpeed: 0.35,
  demoPhoneW: 300,
  titleSize: 72,
  titleLineGap: 6,
  stepsAfterTitle: 28,
  stepPadY: 12,
  stepNumSize: 26,
  stepTitleSize: 28,
  stepBodySize: 22,
  stepBodyGap: 6,
  logosTitleSize: 26,
  logosTitleGap: 14,
  ctaH: 84,
  ctaFontSize: 28,
  ctaPadY: 22,
  ctaPadX: 28,
}

export const DEFAULT_APP_PROMO_LAYOUT: AppPromoLayout = {
  topPad: 16,
  sidePad: 72,
  bottomPad: 56,
  bottomExtra: 40,
  colGap: 36,
  phoneW: 300,
  titleSize: 72,
  titleLineGap: 6,
  featuresAfterTitle: 16,
  featurePadY: 12,
  featureNumSize: 28,
  featureTitleSize: 32,
  featureBodySize: 23,
  featureBodyGap: 6,
  ctaH: 84,
  ctaFontSize: 30,
  subCtaGap: 14,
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

/** Labels + slider ranges for the Paid Ad admin UI (−1000…1000 for free positioning). */
const TWEAK = { min: -1000, max: 1000 } as const

export const TAP_TRACKER_PARAM_META: Record<
  keyof TapTrackerLayout,
  { label: string; min: number; max: number; step?: number }
> = {
  topPad: { label: 'Space above headline (from top edge)', ...TWEAK },
  sidePad: { label: 'Left/right page margin', ...TWEAK },
  bottomPad: { label: 'Space under yellow CTA (from bottom)', ...TWEAK },
  colGap: { label: 'Gap between steps column & brewery carousel', ...TWEAK },
  logoTile: { label: 'Brewery placeholder tile size', ...TWEAK },
  logoGap: { label: 'Space between carousel tiles', ...TWEAK },
  logoRadius: { label: 'Carousel tile corner roundness', ...TWEAK },
  carouselSpeed: { label: 'Carousel scroll speed (px per frame)', min: -5, max: 5, step: 0.05 },
  demoPhoneW: { label: 'Tap Tracker demo phone width', ...TWEAK },
  titleSize: { label: '“Come back / Earn free beer” headline size', ...TWEAK },
  titleLineGap: { label: 'Gap between headline lines', ...TWEAK },
  stepsAfterTitle: { label: 'Space below headline → 01/02/03 steps', ...TWEAK },
  stepPadY: { label: 'Vertical padding around each how-to step', ...TWEAK },
  stepNumSize: { label: 'How-to step number size (01, 02, 03)', ...TWEAK },
  stepTitleSize: { label: 'How-to step title size', ...TWEAK },
  stepBodySize: { label: 'How-to step description size', ...TWEAK },
  stepBodyGap: { label: 'Gap between step title and description', ...TWEAK },
  logosTitleSize: { label: '“Participating Breweries” heading size', ...TWEAK },
  logosTitleGap: { label: 'Space below logos heading → carousel', ...TWEAK },
  ctaH: { label: 'Yellow CTA button height', ...TWEAK },
  ctaFontSize: { label: 'Yellow CTA button text size', ...TWEAK },
  ctaPadY: { label: 'CTA button top/bottom inner padding', ...TWEAK },
  ctaPadX: { label: 'CTA button left/right inner padding', ...TWEAK },
}

export const APP_PROMO_PARAM_META: Record<
  keyof AppPromoLayout,
  { label: string; min: number; max: number; step?: number }
> = {
  topPad: { label: 'Space above headline (from top edge)', ...TWEAK },
  sidePad: { label: 'Left/right page margin', ...TWEAK },
  bottomPad: { label: 'Space under yellow CTA (from bottom)', ...TWEAK },
  bottomExtra: { label: 'Extra room above CTA for “Free on iPhone…”', ...TWEAK },
  colGap: { label: 'Gap between feature list & phone image', ...TWEAK },
  phoneW: { label: 'App demo phone width', ...TWEAK },
  titleSize: { label: '“Brewery scene / In your pocket” headline size', ...TWEAK },
  titleLineGap: { label: 'Gap between headline lines', ...TWEAK },
  featuresAfterTitle: { label: 'Space below headline → 01–04 features', ...TWEAK },
  featurePadY: { label: 'Vertical padding around each feature row', ...TWEAK },
  featureNumSize: { label: 'Feature number size (01, 02, 03, 04)', ...TWEAK },
  featureTitleSize: { label: 'Feature title size (Find breweries…)', ...TWEAK },
  featureBodySize: { label: 'Feature description size', ...TWEAK },
  featureBodyGap: { label: 'Gap between feature title and description', ...TWEAK },
  ctaH: { label: 'Yellow CTA button height', ...TWEAK },
  ctaFontSize: { label: 'Yellow CTA button text size', ...TWEAK },
  subCtaGap: { label: 'Space above “Free on iPhone and Android”', ...TWEAK },
  subCtaSize: { label: '“Free on iPhone and Android” text size', ...TWEAK },
}
