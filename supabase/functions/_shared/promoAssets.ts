/** Tap Tracker / app promo image assets used by templates + Remotion. */

export const TAP_TRACKER_FILES = {
  mugFilled: "mug-filled.png",
  mugEmpty: "mug-empty.png",
  arrow: "arrow.png",
} as const;

/** SVG sources — prefer in Remotion so mugs stay sharp (kept for future glass row). */
export const TAP_TRACKER_SVG = {
  mugFilled: "mug-filled.svg",
  mugEmpty: "mug-empty.svg",
} as const;

/**
 * Default phone mockup when brand_profiles.app_image_url is empty.
 * Must be a full URL (not "/…") — the Supabase CLI treats root-relative
 * paths as files to bundle and fails deploy with "open /….png: invalid argument".
 */
export const DEFAULT_APP_PHONE = "https://hoppeningsco.com/HoppeningsIphoneBent.png";

export interface PromoAssets {
  mugFilled?: string | null;
  mugEmpty?: string | null;
  arrow?: string | null;
  /** @deprecated Brewery logos removed — carousel uses placeholders. */
  logos?: (string | null)[];
}

/** Public URL path for a tap-tracker asset (Remotion / browser). */
export function tapTrackerPublicPath(file: string): string {
  return `/assets/tap-tracker/compact/${file}`;
}

/** Absolute public URL for Edge Function fetches (after the site is deployed). */
export function tapTrackerSiteUrl(file: string, site = "https://hoppeningsco.com"): string {
  return `${site.replace(/\/$/, "")}/assets/tap-tracker/compact/${file}`;
}

/** Browser/Remotion URLs — brewery logos omitted (placeholder carousel). */
export function publicPromoAssets(): PromoAssets {
  return {
    mugFilled: `/assets/tap-tracker/${TAP_TRACKER_SVG.mugFilled}`,
    mugEmpty: `/assets/tap-tracker/${TAP_TRACKER_SVG.mugEmpty}`,
    arrow: tapTrackerPublicPath(TAP_TRACKER_FILES.arrow),
    logos: [],
  };
}
