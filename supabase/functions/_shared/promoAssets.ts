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

/** Screen-recording demos for Paid Ad Remotion exports (H.264 under public/assets/promos). */
export const PROMO_DEMO_FILES = {
  tapTracker: "tap-tracker-demo.mp4",
  tapTrackerPoster: "tap-tracker-demo-poster.jpg",
  appEvents: "app-events-demo.mp4",
  appEventsPoster: "app-events-demo-poster.jpg",
} as const;

/** Source aspect of the iPhone screen recordings (1320×2868). */
export const PROMO_DEMO_ASPECT = 2868 / 1320;

/** Length of each demo in seconds (used to size Paid Ad scene duration). */
export const PROMO_DEMO_DURATION_SEC = {
  tap_tracker: 20.35,
  app: 15.53,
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
  /** Tap Tracker screen recording (Remotion). */
  demoTapTracker?: string | null;
  demoTapTrackerPoster?: string | null;
  /** App / Events screen recording (Remotion). */
  demoApp?: string | null;
  demoAppPoster?: string | null;
}

/** Public URL path for a tap-tracker asset (Remotion / browser). */
export function tapTrackerPublicPath(file: string): string {
  return `/assets/tap-tracker/compact/${file}`;
}

export function promoDemoPublicPath(file: string): string {
  return `/assets/promos/${file}`;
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
    demoTapTracker: promoDemoPublicPath(PROMO_DEMO_FILES.tapTracker),
    demoTapTrackerPoster: promoDemoPublicPath(PROMO_DEMO_FILES.tapTrackerPoster),
    demoApp: promoDemoPublicPath(PROMO_DEMO_FILES.appEvents),
    demoAppPoster: promoDemoPublicPath(PROMO_DEMO_FILES.appEventsPoster),
  };
}
