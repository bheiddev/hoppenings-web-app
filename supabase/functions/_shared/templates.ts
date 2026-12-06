import { COVER_LIST, type CoverPreview, type SlideItem, type SlideSpec } from "./slides.ts";
import { PROMO_DEMO_ASPECT, type PromoAssets } from "./promoAssets.ts";
import {
  resolveAppPromoLayout,
  resolveTapTrackerLayout,
  type PromoLayoutOverrides,
} from "./promoLayout.ts";

export type { AppPromoLayout, PromoLayoutOverrides, TapTrackerLayout } from "./promoLayout.ts";
export {
  DEFAULT_APP_PROMO_LAYOUT,
  DEFAULT_TAP_TRACKER_LAYOUT,
  REEL_SAFE_BOTTOM,
  REEL_SAFE_TOP,
  resolveAppPromoLayout,
  resolveTapTrackerLayout,
} from "./promoLayout.ts";

// Slide templates. LAYOUT lives here (version-controlled); COLORS/FONTS/LOGO come from brand_profiles.
// Satori accepts plain { type, props } element objects, so no JSX build step is needed.
// Satori rules: every <div> with more than one child must set display: "flex"; flexbox only.

/** Carousel / Paid Ad JPEG canvas (4:5). Reels use their own frame — do not couple to this. */
export const WIDTH = 1080;
export const HEIGHT = 1350;

/** @deprecated Slide canvas height only — reels no longer share this layout. */
export function layoutHeight(): number {
  return HEIGHT;
}
/** @deprecated No-op identity — slides always lay out at HEIGHT. */
export function withSlideHeight<T>(_h: number, fn: () => T): T {
  return fn();
}

/** Type scale — slightly larger for readability (older audience). */
function ts(size: number): number {
  return Math.round(size * 1.12);
}

/**
 * Max photo banner height so object-fit:cover keeps ≥85% of a typical 3:2 image's width.
 * visibleFrac = frameW / (imgW * frameH/imgH) = frameW * (2/3) / frameH ≥ 0.85
 */
function maxPhotoHForWidth(frameW: number): number {
  return Math.floor((frameW * (2 / 3)) / 0.85);
}

// Font family names registered in render-slide.
export const DISPLAY = "Display"; // Fjalla One 400, uppercase
export const BODY = "Body";       // Be Vietnam Pro 400/600/700

export interface BrandColors {
  primary: string;        // #5D2525
  primary_dark: string;   // #3A1515
  accent: string;         // #F8C701
  cream: string;          // #F9F7F2
  charcoal: string;       // #1A1A1A
  text_primary: string;   // #2D2926
  text_secondary: string; // #665E5A
  border: string;         // #E5DFD6
  tan: string;            // #E5DFD6 card background (cover hero card)
}

export const DEFAULT_COLORS: BrandColors = {
  primary: "#5D2525",
  primary_dark: "#3A1515",
  accent: "#F8C701",
  cream: "#F9F7F2",
  charcoal: "#1A1A1A",
  text_primary: "#2D2926",
  text_secondary: "#665E5A",
  border: "#E5DFD6",
  tan: "#E5DFD6",
};

export interface Brand {
  name: string;
  colors: BrandColors;
  logo_url: string | null;       // used on dark slides
  logo_light_url: string | null; // used on the cream end slide (falls back to wordmark)
  handle: string;
  cta_text: string;
  /** End-slide app mockup as a data: URI (render-slide fetches brand_profiles.app_image_url). */
  appImageData?: string | null;
  /** Tap Tracker promo images (mugs, arrow, brewery logos). */
  promoAssets?: PromoAssets | null;
  /** Optional Paid Ad / admin layout overrides for promo templates. */
  promoLayout?: PromoLayoutOverrides | null;
}

/** Merge whatever is stored in brand_profiles.colors over the defaults. */
// deno-lint-ignore no-explicit-any
export function resolveColors(stored: Record<string, any> | null | undefined): BrandColors {
  return { ...DEFAULT_COLORS, ...(stored ?? {}) } as BrandColors;
}

// deno-lint-ignore no-explicit-any
export type El = { type: string; props: Record<string, any> };
type Child = El | string | null | false | undefined;

// deno-lint-ignore no-explicit-any
function h(type: string, style: Record<string, any> | null, ...children: Child[]): El {
  const kids = children.filter((c) => c !== null && c !== false && c !== undefined) as (El | string)[];
  return {
    type,
    props: {
      style: { display: "flex", ...(style ?? {}) },
      children: kids.length === 0 ? undefined : kids.length === 1 ? kids[0] : kids,
    },
  };
}
function img(src: string, height: number, extra: Record<string, unknown> = {}): El {
  return { type: "img", props: { src, height, style: { height, objectFit: "contain", ...extra } } };
}

// ---------------------------------------------------------------------------
// Reel animation tags. The JPEG render ignores them (stripAnim runs before Satori); the admin's
// Remotion adapter reads them to animate each tagged element INTO its static position.
//   kind:   fade | rise (up + fade) | slide (sideways) | pop (scale) | wipe (scaleX from left)
//           | words (word-by-word blur-in, for text nodes) | zoom (Ken Burns) | focus (blur→sharp)
//   order:  choreography step; the adapter starts it at order * ORDER_FRAMES (6) frames
//   offset: extra frames on top of that (for staggered rows)
// ---------------------------------------------------------------------------
export type AnimKind =
  | "fade"
  | "rise"
  | "slide"
  | "pop"
  | "pulse"
  | "wipe"
  | "words"
  | "zoom"
  | "focus"
  | "marquee"
  | "cycle";
export interface Anim {
  kind: AnimKind;
  order: number;
  offset?: number;
  /** Absolute start frame; when set, ignores the order/lead beat grid. */
  at?: number;
  /** Entrance length in frames (defaults to the global DURATION). */
  duration?: number;
  dir?: "left" | "right";
  /** Marquee: loop distance in px (width of one tile set). */
  distance?: number;
  /** Marquee: pixels per frame (default ~0.35 ≈ slow). */
  speed?: number;
  /** Cycle: seconds each child stays visible (default 1). */
  intervalSec?: number;
}
function anim<T extends El | null>(el: T, a: Anim): T {
  if (el) el.props.anim = a;
  return el;
}
/** Copy of an element tree without reel animation tags (Satori gets this). */
export function stripAnim(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripAnim);
  if (!node || typeof node !== "object") return node;
  const el = node as El;
  // Remotion-only video nodes → poster <img> for Satori JPEG renders.
  if (el.type === "video") {
    const p = el.props ?? {};
    const poster = (p.poster as string | undefined) || null;
    const style = { ...(p.style as Record<string, unknown> | undefined) };
    if (poster) {
      return {
        type: "img",
        props: {
          src: poster,
          width: p.width,
          height: p.height,
          style: { ...style, objectFit: style.objectFit ?? "cover" },
        },
      };
    }
    return {
      type: "div",
      props: {
        style: {
          display: "flex",
          width: p.width ?? style.width,
          height: p.height ?? style.height,
          backgroundColor: "#111111",
          borderRadius: style.borderRadius ?? 36,
          flexShrink: 0,
        },
      },
    };
  }
  const { anim: a, children, ...props } = el.props ?? {};
  // Cycle carousels → keep only the first child for static JPEG frames.
  let nextChildren = children;
  if (a?.kind === "cycle") {
    const kids = Array.isArray(children) ? children : children != null ? [children] : [];
    nextChildren = kids[0];
  }
  return {
    ...el,
    props: {
      ...props,
      ...(nextChildren === undefined ? {} : { children: stripAnim(nextChildren) }),
    },
  };
}

/** "#F9F7F2" + 0.78 -> "rgba(249, 247, 242, 0.78)" */
function alpha(hex: string, a: number): string {
  const m = hex.replace("#", "");
  const n = parseInt(m.length === 3 ? m.split("").map((c) => c + c).join("") : m, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Cut long scraped text at a word boundary (no trailing commas/dashes before the ellipsis). */
function truncate(text: string, max: number): string {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= max) return t.replace(/[\s,;:.–-]+$/, "");
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.–-]+$/g, "") + "…";
}

const PAD = 88;

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

// Solid brand backgrounds on purpose: gradients cost ~400ms of CPU per slide in resvg,
// which pushed slides over the Edge Function CPU limit (HTTP 546).
function darkFrame(b: Brand, variant: "deep" | "maroon", ...children: Child[]): El {
  const c = b.colors;
  return h("div", {
    width: WIDTH, height: HEIGHT, flexDirection: "column", padding: PAD,
    backgroundColor: variant === "deep" ? c.primary_dark : c.primary,
    color: "#FFFFFF", fontFamily: BODY,
  }, ...children);
}

function eyebrow(b: Brand, text: string, color?: string): El {
  return h("div", {
    fontFamily: BODY, fontWeight: 600, fontSize: 28, letterSpacing: "0.28em",
    textTransform: "uppercase", color: color ?? b.colors.accent,
  }, text);
}

function goldRule(b: Brand, width = 96): El {
  return h("div", { width, height: 8, backgroundColor: b.colors.accent });
}

function wordmark(b: Brand, color: string, size = 44, logo: string | null = b.logo_url): El {
  return logo
    ? img(logo, size + 12)
    : h("div", {
      fontFamily: DISPLAY, fontSize: size, letterSpacing: "0.04em", textTransform: "uppercase", color,
    }, b.name);
}


function priceBlock(b: Brand, price: string, size = 30): El {
  return h("div", {
    flexShrink: 0, alignItems: "center", fontFamily: DISPLAY, fontSize: size, lineHeight: 1.2, letterSpacing: "0.08em",
    color: b.colors.primary_dark, backgroundColor: b.colors.accent, padding: "14px 20px", borderRadius: 6,
  }, price);
}

// ---------------------------------------------------------------------------
// Slides
// ---------------------------------------------------------------------------

// Cover: the original deep-maroon intro (date, headline, city, gold swipe button) with two
// columns below it: a hero photo card for the coolest item, and a short "Also today" list.
// Solid colors only (gradients are too CPU-heavy in resvg).
const COL_GAP = 36;
const HERO_W = Math.floor((WIDTH - PAD * 2 - COL_GAP) / 2); // equal columns
const LIST_W = HERO_W;
/** Cover hero photo — max allowed by crop rule for the column width. */
const HERO_PHOTO_H = 340;
function heroPhotoH(): number {
  return Math.min(HERO_PHOTO_H, maxPhotoHForWidth(HERO_W));
}

function cover(b: Brand, s: Extract<SlideSpec, { kind: "cover" }>): El {
  const [hero, ...list] = s.previews ?? [];
  const big = !hero; // nothing to preview: keep the original big headline
  const c = b.colors;
  // Reserve bottom band for the absolute CTA (padding + button height).
  const ctaH = 92;
  const topPad = 64;
  const bottomReserve = 56 + ctaH + 16;

  return h("div", {
    width: WIDTH, height: HEIGHT, flexDirection: "column",
    backgroundColor: c.primary_dark, color: "#FFFFFF", fontFamily: BODY,
    padding: `${topPad}px ${PAD}px ${bottomReserve}px ${PAD}px`,
    position: "relative",
  },
    anim(h("div", {
      flexShrink: 0, fontFamily: BODY, fontWeight: 700, fontSize: ts(42), letterSpacing: "0.2em",
      textTransform: "uppercase", color: c.accent,
    }, s.dateEyebrow), { kind: "fade", order: 0 }),
    h("div", {
      flexDirection: "column", justifyContent: "flex-start", flexShrink: 0,
      marginTop: big ? 14 : 16,
    },
      anim(goldRule(b, 120), { kind: "wipe", order: 1 }),
      h("div", {
        flexDirection: "column", marginTop: big ? 22 : 16, fontFamily: DISPLAY, fontSize: big ? ts(160) : ts(108),
        lineHeight: 0.94, letterSpacing: "0.02em", textTransform: "uppercase", color: "#FFFFFF",
      },
        anim(h("div", null, "What's"), { kind: "words", order: 2 }),
        anim(h("div", null, "Hoppening?"), { kind: "words", order: 3 }),
      ),
      anim(h("div", {
        marginTop: big ? 16 : 12, fontFamily: DISPLAY, fontSize: big ? ts(68) : ts(52), lineHeight: 1, letterSpacing: "0.04em",
        textTransform: "uppercase", color: c.accent,
      }, `In ${s.city}`), { kind: "words", order: 4 }),
    ),
    hero
      ? h("div", {
        flexGrow: 1, flexShrink: 1, minHeight: 0, width: WIDTH - PAD * 2, marginTop: 28,
        // Sit the preview columns in the mid band so the frame doesn’t feel top-heavy.
        justifyContent: "flex-end", alignItems: "flex-start",
      },
        h("div", {
          justifyContent: "space-between", alignItems: "flex-start",
          width: WIDTH - PAD * 2,
        },
          anim(heroCard(b, hero), { kind: "rise", order: 5 }),
          list.length ? alsoToday(b, list) : null,
        ))
      : null,
    h("div", {
      position: "absolute", left: PAD, right: PAD, bottom: 56,
      alignItems: "center", justifyContent: "center", height: ctaH,
    },
      anim(h("div", {
        fontFamily: DISPLAY, fontSize: ts(34), letterSpacing: "0.14em", textTransform: "uppercase",
        color: c.primary_dark, backgroundColor: c.accent, padding: "24px 40px",
      }, "Today's lineup loading…"), { kind: "pop", order: 9 }),
    ),
  );
}

/** Rough word wrap for uppercase Fjalla (~0.52em/char — conservative so titles don't clip). */
const DISPLAY_EM = 0.52;
function wrapCount(text: string, size: number, width: number): { lines: number; longestWord: number } {
  const perLine = Math.max(1, Math.floor(width / (size * DISPLAY_EM)));
  let lines = 1, used = 0, longestWord = 0;
  for (const word of text.trim().split(/\s+/)) {
    longestWord = Math.max(longestWord, word.length);
    const need = used === 0 ? word.length : used + 1 + word.length;
    if (need <= perLine) used = need;
    else { lines++; used = word.length; }
  }
  return { lines, longestWord: longestWord / perLine };
}

/** Biggest size from `options` ([size, maxLines], largest first) that fits without cutting words. */
function fitText(text: string, width: number, options: [number, number][]): { size: number; text: string; lines: number } {
  const t = text.trim().replace(/\s+/g, " ");
  for (const [size, maxLines] of options) {
    const w = wrapCount(t, size, width);
    if (w.lines <= maxLines && w.longestWord <= 1) return { size, text: t, lines: w.lines };
  }
  const [size, maxLines] = options[options.length - 1];
  return { size, text: truncate(t, Math.floor(width / (size * DISPLAY_EM)) * maxLines), lines: maxLines };
}

/** Left column: hero photo + label/title/brewery (full blurb lives on the featured slide). */
function heroCard(b: Brand, pv: CoverPreview): El {
  const c = b.colors;
  const inner = HERO_W - 48;
  const fit = fitText(pv.title, inner, [[ts(44), 2], [ts(38), 2], [ts(32), 2]]);
  const breweryChars = Math.floor(inner / (ts(22) * 0.52));
  const desc = (pv.description ?? "").trim();
  const descText = desc
    ? truncate(desc, Math.floor(inner / (ts(20) * 0.48)) * 2)
    : null;
  const photoH = heroPhotoH();
  return h("div", {
    width: HERO_W, flexDirection: "column", flexShrink: 0, backgroundColor: c.tan, borderRadius: 18, overflow: "hidden",
  },
    pv.imageData
      ? anim({
        type: "img",
        props: {
          src: pv.imageData, width: HERO_W, height: photoH,
          style: { width: HERO_W, height: photoH, objectFit: "cover", borderTopLeftRadius: 18, borderTopRightRadius: 18 },
        },
      }, { kind: "zoom", order: 5 })
      : h("div", {
        width: HERO_W, height: photoH, alignItems: "center", justifyContent: "center", padding: 24,
        backgroundColor: c.primary, fontFamily: DISPLAY, fontSize: 64, lineHeight: 1, textTransform: "uppercase",
        color: c.accent, textAlign: "center",
      }, pv.type === "release" ? "New beer" : pv.time),
    h("div", { flexDirection: "column", padding: "16px 22px 20px 22px" },
      h("div", {
        fontWeight: 700, fontSize: ts(20), letterSpacing: "0.14em", textTransform: "uppercase", color: c.primary,
      }, pv.type === "release" ? "New beer release" : pv.label),
      h("div", {
        marginTop: 18, fontFamily: DISPLAY, fontSize: fit.size, lineHeight: 1.05, letterSpacing: "0.01em",
        textTransform: "uppercase", color: c.primary_dark,
      }, fit.text),
      h("div", {
        marginTop: 8, fontWeight: 700, fontSize: ts(22), color: c.primary,
        whiteSpace: "nowrap", overflow: "hidden",
      }, truncate(pv.brewery, breweryChars)),
      descText
        ? h("div", {
          marginTop: 8, fontWeight: 500, fontSize: ts(20), lineHeight: 1.3, color: alpha(c.primary_dark, 0.72),
        }, descText)
        : null,
    ),
  );
}

/** Right column: other items — natural stack, even padding (no forced height / space-between). */
function alsoToday(b: Brand, list: CoverPreview[]): El {
  const c = b.colors;
  const rows = list.slice(0, COVER_LIST);
  const titleW = LIST_W - 8;

  return h("div", {
    width: LIST_W, flexDirection: "column", flexShrink: 0,
  },
    anim(h("div", {
      flexShrink: 0, fontWeight: 700, fontSize: ts(24), letterSpacing: "0.18em",
      textTransform: "uppercase", color: c.accent, width: LIST_W,
    }, "Also today"), { kind: "fade", order: 6 }),
    h("div", { flexDirection: "column", marginTop: 24, width: LIST_W },
      ...rows.map((pv, i) => {
        const fit = fitText(pv.title, titleW, [
          [ts(30), 1], [ts(26), 2], [ts(22), 2],
        ]);
        const top = pv.type === "release" ? "New beer" : `${pv.label} · ${pv.time}`;
        const last = i === rows.length - 1;
        return anim(h("div", {
          flexDirection: "column", flexShrink: 0, width: LIST_W,
          paddingTop: 12, paddingBottom: 12,
          borderBottom: last ? "none" : `1px solid ${alpha(c.cream, 0.16)}`,
        },
          h("div", {
            fontWeight: 700, fontSize: ts(16), letterSpacing: "0.1em", textTransform: "uppercase",
            color: c.accent, width: LIST_W,
          }, truncate(top, Math.floor(titleW / (ts(16) * DISPLAY_EM)))),
          h("div", {
            marginTop: 6, fontFamily: DISPLAY, fontSize: fit.size, lineHeight: 1.08, letterSpacing: "0.01em",
            textTransform: "uppercase", color: "#FFFFFF", width: titleW,
          }, fit.text),
          h("div", {
            marginTop: 6, fontWeight: 600, fontSize: ts(18), color: alpha(c.cream, 0.72),
            width: LIST_W,
          }, truncate(pv.brewery, Math.floor(titleW / (ts(18) * 0.48)))),
        ), { kind: "rise", order: 6, offset: 4 + i * 5 });
      }),
    ),
  );
}

function featured(b: Brand, s: Extract<SlideSpec, { kind: "featured" }>): El {
  return s.item.imageData ? featuredWithPhoto(b, s, s.item.imageData) : featuredPlain(b, s);
}

function featuredHeader(b: Brand, s: Extract<SlideSpec, { kind: "featured" }>): El {
  return anim(h("div", { justifyContent: "space-between", alignItems: "center" },
    eyebrow(b, s.of > 1 ? `${s.label ?? "Featured"} · ${s.n} of ${s.of}` : (s.label ?? "Featured")),
    h("div", {
      fontWeight: 600, fontSize: ts(26), letterSpacing: "0.14em", color: alpha(b.colors.cream, 0.78),
    }, s.dateEyebrow),
  ), { kind: "fade", order: 0 });
}

/** Slightly smaller type for long brewery / collab names so they can wrap cleanly. */
function featuredBrewerySize(name: string): number {
  const n = name.trim().length;
  if (n > 36) return ts(30);
  if (n > 28) return ts(32);
  if (n > 22) return ts(34);
  return ts(38);
}

function featuredBrewery(b: Brand, name: string): El {
  // Allow up to 2 lines — nowrap + overflow:hidden was clipping dual-location / collab names.
  const fontSize = featuredBrewerySize(name);
  const lineH = 1.2;
  const nameW = WIDTH - PAD * 2 - 60; // full content width minus gold dash + gap
  const lines = Math.min(2, Math.max(1, estLines(name, fontSize, 0.55, nameW)));
  return h("div", {
    alignItems: "flex-start", flexShrink: 0, width: "100%", fontWeight: 700, fontSize,
    letterSpacing: "0.06em", textTransform: "uppercase", color: alpha(b.colors.cream, 0.78),
  },
    h("div", {
      width: 40, height: 4, flexShrink: 0, backgroundColor: b.colors.accent,
      marginRight: 20, marginTop: Math.round(fontSize * 0.5),
    }),
    h("div", {
      flexShrink: 1, minWidth: 0, flexGrow: 1, width: nameW, lineHeight: lineH,
      maxHeight: Math.ceil(fontSize * lineH * lines) + 2, overflow: "hidden",
    }, name),
  );
}

/** Release style/ABV under the brewery on featured slides. */
function featuredMeta(b: Brand, meta: string | null | undefined, size = 32, marginTop = 16): El | null {
  if (!meta) return null;
  return anim(h("div", {
    flexShrink: 0, marginTop, fontWeight: 600, fontSize: ts(size), letterSpacing: "0.06em",
    textTransform: "uppercase", color: b.colors.accent,
  }, meta), { kind: "fade", order: 3, offset: 4 });
}

function cleanText(t: string): string {
  return t.trim().replace(/\s+/g, " ");
}
/** Hard cap so event / beer-release copy always fits the featured frame. */
const FEATURED_DESC_MAX = 160;
function plainDescSize(t: string): number {
  const n = cleanText(t).length;
  return n <= 90 ? 34 : n <= 130 ? 30 : 26;
}

function featuredPlain(b: Brand, s: Extract<SlideSpec, { kind: "featured" }>): El {
  const it = s.item;
  const titleSize = ts(132);
  return darkFrame(b, "maroon",
    featuredHeader(b, s),
    // Pack content up under the header — avoid vertically centering in empty maroon.
    h("div", { flexDirection: "column", justifyContent: "flex-start", flexGrow: 1, marginTop: 28 },
      h("div", { alignItems: "center" },
        anim(h("div", {
          fontFamily: DISPLAY, fontSize: ts(84), letterSpacing: "0.04em", textTransform: "uppercase",
          color: b.colors.accent,
        }, it.time), { kind: "slide", order: 1, dir: "left" }),
        it.price ? anim(h("div", { marginLeft: 28 }, priceBlock(b, it.price, ts(40))), { kind: "pop", order: 2 }) : null,
      ),
      anim(h("div", {
        marginTop: 18, fontFamily: DISPLAY, fontSize: titleSize, lineHeight: 0.98, letterSpacing: "0.02em",
        textTransform: "uppercase", color: "#FFFFFF", maxHeight: titleSize * 0.98 * 3 + 8, overflow: "hidden",
      }, truncate(it.title, 42)), { kind: "words", order: 2 }),
      anim(h("div", { marginTop: 22 }, featuredBrewery(b, it.brewery)), { kind: "rise", order: 3 }),
      featuredMeta(b, it.meta, 34, 14),
      it.description
        ? anim(h("div", {
          marginTop: 20, fontSize: ts(plainDescSize(it.description)), lineHeight: 1.4, color: "#FFFFFF",
          maxHeight: ts(plainDescSize(it.description)) * 1.4 * 4 + 4, overflow: "hidden",
        }, truncate(cleanText(it.description), FEATURED_DESC_MAX)), { kind: "fade", order: 4 })
        : null,
    ),
  );
}


// Photo banner across the top; text fills the bottom ~60%.
// Solid colors only (gradients are too CPU-heavy in resvg).
// Every photo is the same height; the description is cut (with "…") to fit what's left below it.
/** ~40% of the 1350px slide canvas — brewery image; remaining ~60% is copy. */
const PHOTO_H_BASE = 540;
function photoH(): number {
  return Math.min(PHOTO_H_BASE, maxPhotoHForWidth(WIDTH));
}
const CONTENT_W = WIDTH - PAD * 2;
/** Rough line count for text of a given size/width (Fjalla is condensed: ~0.42em per char). */
function estLines(text: string, fontSize: number, emPerChar: number, width: number): number {
  return Math.max(1, Math.ceil((text.length * fontSize * emPerChar) / width));
}
function featuredWithPhoto(b: Brand, s: Extract<SlideSpec, { kind: "featured" }>, src: string): El {
  const c = b.colors;
  const it = s.item;
  const title = truncate(it.title, 60);
  const titleSize = ts(title.length <= 16 ? 108 : title.length <= 28 ? 96 : 84);
  const titleLines = Math.min(3, estLines(title, titleSize, 0.42, CONTENT_W));
  const bannerH = photoH();

  // Roomier copy band under the shorter photo.
  const top = 40, bottom = 48;
  const brewerySize = featuredBrewerySize(it.brewery);
  const breweryLines = Math.min(2, Math.max(1, estLines(it.brewery, brewerySize, 0.55, CONTENT_W - 60)));
  const breweryH = brewerySize * 1.2 * breweryLines;
  const used = 64 /* time row */ + 12 + titleLines * titleSize * 0.98 + 18 + breweryH +
    (it.meta ? 12 + 32 : 0) + 16;
  const descSize = ts(32), lineH = descSize * 1.4;
  const descLines = Math.min(5, Math.max(0, Math.floor((HEIGHT - bannerH - top - bottom - used) / lineH)));
  const charsPerLine = Math.floor(CONTENT_W / (descSize * 0.52));
  const descFull = it.description ? cleanText(it.description) : "";
  const room = descLines > 0 ? Math.min(FEATURED_DESC_MAX, descLines * charsPerLine - 4) : 0;
  const desc = room > 20 && descFull ? truncate(descFull, room) : "";

  return h("div", {
    width: WIDTH, height: HEIGHT, flexDirection: "column",
    backgroundColor: c.primary_dark, color: "#FFFFFF", fontFamily: BODY,
  },
    // minHeight locks the banner so flex children can't collapse the photo.
    h("div", { width: WIDTH, height: bannerH, minHeight: bannerH, flexShrink: 0 },
      anim({ type: "img", props: { src, width: WIDTH, height: bannerH, style: { width: WIDTH, height: bannerH, objectFit: "cover", objectPosition: "center center" } } },
        { kind: "zoom", order: 0 }),
    ),
    h("div", {
      flexDirection: "column", justifyContent: "flex-start", flexGrow: 1, flexShrink: 1,
      minHeight: 0, overflow: "hidden",
      padding: `${top}px ${PAD}px ${bottom}px ${PAD}px`,
    },
      h("div", { alignItems: "center", flexShrink: 0, width: "100%" },
        anim(h("div", {
          flexShrink: 0, fontFamily: DISPLAY, fontSize: ts(72), letterSpacing: "0.04em",
          textTransform: "uppercase", color: c.accent,
        }, it.time), { kind: "slide", order: 1, dir: "left" }),
        it.price ? anim(h("div", { marginLeft: 26, flexShrink: 0 }, priceBlock(b, it.price, ts(38))), { kind: "pop", order: 2 }) : null,
      ),
      anim(h("div", {
        flexShrink: 0, marginTop: 12, fontFamily: DISPLAY, fontSize: titleSize, lineHeight: 0.98,
        letterSpacing: "0.02em", textTransform: "uppercase", color: "#FFFFFF",
        maxHeight: titleSize * 0.98 * 3 + 8, overflow: "hidden", width: "100%",
      }, title), { kind: "words", order: 2 }),
      anim(h("div", { flexShrink: 0, marginTop: 18, width: "100%" }, featuredBrewery(b, it.brewery)), { kind: "rise", order: 3 }),
      featuredMeta(b, it.meta, 32, 12),
      desc
        ? anim(h("div", {
          flexShrink: 0, marginTop: 18, fontSize: descSize, lineHeight: 1.4, color: "#FFFFFF",
          maxHeight: descLines * lineH + 2, overflow: "hidden", width: "100%",
        }, desc), { kind: "fade", order: 4 })
        : null,
    ),
  );
}

/** Width of the time column: just wide enough for the longest time on this slide. */
function timeColWidth(items: SlideItem[]): number {
  const longest = Math.max(...items.map((i) => (i.type === "release" ? "New" : i.time).length), 4);
  return Math.min(250, Math.max(130, Math.round(longest * 19 + 28)));
}

function lineupRow(b: Brand, it: SlideItem, timeW: number, isLast: boolean): El {
  const left = it.type === "release" ? "New" : it.time;
  const sub = it.type === "release" && it.meta ? `${it.brewery} · ${it.meta}` : it.brewery;
  return h("div", {
    alignItems: "flex-start", flexShrink: 0, padding: "22px 0",
    borderBottom: isLast ? "none" : "2px solid rgba(255,255,255,0.10)",
  },
    h("div", {
      width: timeW, flexShrink: 0, paddingTop: 5, paddingRight: 18, fontWeight: 700, fontSize: ts(26),
      letterSpacing: "0.06em", textTransform: "uppercase", color: b.colors.accent,
    }, left),
    h("div", { flexDirection: "column", flexGrow: 1, flexShrink: 1, minWidth: 0 },
      h("div", {
        fontFamily: DISPLAY, fontSize: ts(48), lineHeight: 1.0, letterSpacing: "0.02em",
        textTransform: "uppercase", color: "#FFFFFF", maxHeight: ts(48) * 2 + 4, overflow: "hidden",
      }, truncate(it.title, 50)),
      h("div", { marginTop: 8, fontSize: ts(28), color: alpha(b.colors.cream, 0.65) }, sub),
      it.blurb
        ? h("div", {
          marginTop: 6, fontSize: ts(26), lineHeight: 1.3, color: alpha(b.colors.cream, 0.5),
          maxHeight: ts(26) * 1.3 * 2 + 2, overflow: "hidden", // up to 2 lines
        }, it.blurb)
        : null,
    ),
    it.price ? h("div", { marginLeft: 20 }, priceBlock(b, it.price)) : null,
  );
}

function list(b: Brand, s: Extract<SlideSpec, { kind: "list" }>): El {
  const timeW = timeColWidth(s.items);
  return darkFrame(b, "deep",
    // header is locked (flexShrink 0) so long rows can never push it up
    h("div", { flexShrink: 0 }, eyebrow(b, s.dateEyebrow)),
    h("div", {
      flexShrink: 0, marginTop: 20, fontFamily: DISPLAY, fontSize: ts(112), lineHeight: 1, letterSpacing: "0.03em",
      textTransform: "uppercase", color: "#FFFFFF",
    }, s.heading),
    h("div", { flexShrink: 0, marginTop: 18 }, goldRule(b)),
    h("div", { flexDirection: "column", flexShrink: 1, minHeight: 0, overflow: "hidden", marginTop: 12 },
      ...s.items.map((it, i) => lineupRow(b, it, timeW, i === s.items.length - 1)),
    ),
    s.moreCount > 0
      ? h("div", {
        flexShrink: 0, marginTop: 22, fontWeight: 600, fontSize: 28, letterSpacing: "0.14em", textTransform: "uppercase",
        color: b.colors.accent,
      }, `+${s.moreCount} more on Hoppenings`)
      : null,
  );
}

function end(b: Brand, s: Extract<SlideSpec, { kind: "end" }>): El {
  return b.appImageData ? endWithPhone(b, s, b.appImageData) : endPlain(b, s);
}

function endPlain(b: Brand, s: Extract<SlideSpec, { kind: "end" }>): El {
  const c = b.colors;
  return h("div", {
    width: WIDTH, height: HEIGHT, flexDirection: "column", padding: PAD,
    backgroundColor: c.cream, color: c.text_primary, fontFamily: BODY,
  },
    anim(eyebrow(b, `${s.city} breweries`, c.primary), { kind: "fade", order: 0 }),
    h("div", { flexDirection: "column", justifyContent: "center", flexGrow: 1 },
      anim(goldRule(b, 120), { kind: "wipe", order: 1 }),
      h("div", {
        flexDirection: "column", marginTop: 40, fontFamily: DISPLAY, fontSize: 128, lineHeight: 0.95,
        letterSpacing: "0.02em", textTransform: "uppercase", color: c.primary,
      },
        anim(h("div", null, "Every event."), { kind: "words", order: 2 }),
        anim(h("div", null, "Every brewery."), { kind: "words", order: 3 }),
        anim(h("div", null, "Every day."), { kind: "words", order: 4 }),
      ),
      anim(h("div", { marginTop: 44, fontSize: 38, lineHeight: 1.45, color: c.text_primary, maxWidth: 860 },
        `Events, beer releases, deals and food trucks across ${s.city}, all in one app.`), { kind: "fade", order: 5 }),
      h("div", { marginTop: 56 },
        anim(h("div", {
          fontFamily: DISPLAY, fontSize: 40, letterSpacing: "0.16em", textTransform: "uppercase",
          color: c.primary_dark, backgroundColor: c.accent, padding: "24px 36px",
        }, s.cta), { kind: "pop", order: 6 }),
      ),
    ),
  );
}

// Flyer-style end slide: big wordmark + tagline on top, "Why Hoppenings?" list on the left,
// app mockup on the right, gold CTA at the bottom. Maroon background like the printed flyer.
const PHONE_W = 400;
const WHY = [
  ["Find", "breweries near you"],
  ["Discover", "events"],
  ["Find", "new beer releases"],
  ["Join", "brewery leaderboards"],
] as const;
function endWithPhone(b: Brand, s: Extract<SlideSpec, { kind: "end" }>, src: string): El {
  const c = b.colors;
  const phoneH = Math.round(PHONE_W * (1100 / 634)); // mockup aspect ratio
  const gold = c.accent;
  const word = (t: string, color: string) => h("div", { color, marginRight: 12 }, t);
  return h("div", {
    width: WIDTH, height: HEIGHT, flexDirection: "column", alignItems: "center",
    padding: "96px 80px 88px 80px", backgroundColor: c.primary, color: "#FFFFFF", fontFamily: BODY,
  },
    // wordmark + tagline
    anim(h("div", {
      fontFamily: DISPLAY, fontSize: 150, lineHeight: 1, letterSpacing: "0.05em",
      textTransform: "uppercase", color: gold,
    }, b.name), { kind: "words", order: 0 }),
    anim(h("div", { marginTop: 22, fontWeight: 700, fontSize: 36, letterSpacing: "0.04em", flexWrap: "wrap", justifyContent: "center" },
      word("The", "#FFFFFF"), word("Brewery Scene", gold), word("in Your", "#FFFFFF"),
      h("div", { color: gold }, "Pocket"),
    ), { kind: "fade", order: 1 }),
    // why list + phone
    h("div", { width: "100%", flexGrow: 1, alignItems: "center", justifyContent: "space-between", marginTop: 24 },
      h("div", { flexDirection: "column", width: 480 },
        anim(h("div", { fontFamily: DISPLAY, fontSize: 64, lineHeight: 1, letterSpacing: "0.02em", color: gold }, "Why Hoppenings?"),
          { kind: "words", order: 2 }),
        anim(h("div", { marginTop: 22, marginBottom: 10 }, goldRule(b, 96)), { kind: "wipe", order: 2 }),
        ...WHY.map(([lead, rest], i) => anim(h("div", { alignItems: "center", marginTop: 26, fontSize: 32, fontWeight: 600 },
          h("div", { width: 14, height: 14, backgroundColor: gold, marginRight: 22, flexShrink: 0 }),
          h("div", { color: gold, marginRight: 10 }, lead),
          h("div", { color: "#FFFFFF" }, rest),
        ), { kind: "rise", order: 3, offset: i * 5 })),
      ),
      anim({ type: "img", props: { src, width: PHONE_W, height: phoneH, style: { width: PHONE_W, height: phoneH, marginRight: -10 } } },
        { kind: "slide", order: 3, dir: "right" }),
    ),
    // CTA
    h("div", { flexDirection: "column", alignItems: "center" },
      anim(h("div", {
        fontFamily: DISPLAY, fontSize: 38, letterSpacing: "0.16em", textTransform: "uppercase",
        color: c.primary_dark, backgroundColor: gold, padding: "22px 40px",
      }, s.cta), { kind: "pop", order: 6 }),
      anim(h("div", { marginTop: 18, fontSize: 26, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: alpha(c.cream, 0.78) },
        "Free on iPhone and Android"), { kind: "fade", order: 7 }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Promo slides (animated)
// ---------------------------------------------------------------------------

/** Phone-framed screen recording for Paid Ad Remotion (Satori falls back to poster via stripAnim). */
function promoPhoneDemo(
  src: string,
  poster: string | null | undefined,
  phoneW: number,
  a: Anim,
): El {
  // Fit inside the 4:5 slide with room for headline + CTA (~220px reserved).
  const maxH = HEIGHT - 220;
  let w = Math.max(120, phoneW);
  let h = Math.round(w * PROMO_DEMO_ASPECT);
  if (h > maxH) {
    h = maxH;
    w = Math.round(h / PROMO_DEMO_ASPECT);
  }
  const radius = Math.round(w * 0.14);
  return anim({
    type: "video",
    props: {
      src,
      poster: poster || undefined,
      width: w,
      height: h,
      style: {
        width: w,
        height: h,
        objectFit: "cover",
        borderRadius: radius,
        flexShrink: 0,
        backgroundColor: "#0a0a0a",
        border: `${Math.max(2, Math.round(w * 0.018))}px solid rgba(255,255,255,0.18)`,
        boxShadow: "0 28px 56px rgba(0,0,0,0.5)",
      },
    },
  }, a);
}

/** One-row brewery carousel: 4 placeholder tiles, duplicated for a seamless marquee. */
function breweryPlaceholderCarousel(b: Brand, L: ReturnType<typeof resolveTapTrackerLayout>): El {
  const c = b.colors;
  const n = 4;
  const tile = Math.max(8, L.logoTile);
  const gap = L.logoGap;
  const setW = n * tile + (n - 1) * gap;
  const mkTile = (i: number) => h("div", {
    width: tile, height: tile, flexShrink: 0,
    borderRadius: Math.max(0, L.logoRadius),
    backgroundColor: alpha(c.cream, 0.14),
    border: `1px solid ${alpha(c.cream, 0.22)}`,
    marginRight: i === n * 2 - 1 ? 0 : gap,
  });
  // Two copies of the 4-tile set so the loop can scroll seamlessly.
  const track = Array.from({ length: n * 2 }, (_, i) => mkTile(i));

  return h("div", {
    flexDirection: "column", width: setW, flexShrink: 0, justifyContent: "flex-start",
  },
    anim(h("div", {
      flexShrink: 0, flexDirection: "column", marginBottom: L.logosTitleGap,
      fontFamily: DISPLAY, fontSize: ts(L.logosTitleSize), letterSpacing: "0.1em", textTransform: "uppercase", lineHeight: 1.15,
    },
      h("div", { color: c.accent }, "Participating"),
      h("div", { color: "#FFFFFF" }, "Breweries"),
    ), { kind: "fade", order: 0 }),
    h("div", {
      width: setW, height: tile, overflow: "hidden", flexShrink: 0,
    },
      anim(h("div", {
        flexDirection: "row", alignItems: "center", flexShrink: 0,
      }, ...track), {
        kind: "marquee",
        order: 4,
        dir: "right",
        distance: setW + gap,
        speed: L.carouselSpeed,
      }),
    ),
  );
}

function promoTapTracker(b: Brand, _s: Extract<SlideSpec, { kind: "promo" }>): El {
  const c = b.colors;
  const L = resolveTapTrackerLayout(b.promoLayout?.tap_tracker);
  const steps = [
    ["01", "Start with $1 off", "Redeem the $1-off perk at a participating brewery to start your Tap Tracker."],
    ["02", "Log your return visits", "Open Hoppenings each time you're back at the brewery."],
    ["03", "Unlock a free beer", "Every 4th visit get a free beer."],
  ] as const;
  const demoSrc = b.promoAssets?.demoTapTracker;
  const demoPoster = b.promoAssets?.demoTapTrackerPoster;
  const tile = Math.max(8, L.logoTile);
  const rightW = demoSrc
    ? Math.max(120, L.demoPhoneW)
    : 4 * tile + 3 * L.logoGap;
  const stepsW = WIDTH - L.sidePad * 2 - rightW - L.colGap;
  const leftW = stepsW;

  // CSS padding cannot go negative — positive = inset, negative = margin shift (pull content up/out).
  const topInset = Math.max(0, L.topPad);
  const topShift = Math.min(0, L.topPad);
  const sideInset = Math.max(0, L.sidePad);
  const bottomInset = Math.max(0, L.bottomPad);

  return h("div", {
    width: WIDTH, height: HEIGHT, flexDirection: "column",
    backgroundColor: c.primary_dark, color: "#FFFFFF", fontFamily: BODY,
    padding: `${topInset}px ${sideInset}px ${bottomInset + L.ctaH + 12}px ${sideInset}px`,
    position: "relative", overflow: "visible",
  },
    // Two columns from the top so headline and phone / brewery column share a baseline.
    h("div", {
      flexGrow: 1, flexShrink: 1, minHeight: 0, width: "100%",
      alignItems: "flex-start", justifyContent: "space-between",
      marginTop: topShift,
    },
      h("div", {
        flexDirection: "column", width: leftW, flexShrink: 0,
        marginRight: L.colGap,
      },
        h("div", {
          flexShrink: 0, flexDirection: "column", fontFamily: DISPLAY, fontSize: ts(L.titleSize), lineHeight: 0.96,
          letterSpacing: "0.02em", textTransform: "uppercase",
        },
          anim(h("div", { color: "#FFFFFF" }, "Come back."), { kind: "words", order: 0 }),
          anim(h("div", { color: c.accent, marginTop: L.titleLineGap }, "Earn free beer."), { kind: "words", order: 1 }),
        ),
        h("div", { flexDirection: "column", marginTop: L.stepsAfterTitle, width: "100%" },
          ...steps.map(([n, title, body], i) => anim(h("div", {
            flexDirection: "column", flexShrink: 0,
            paddingTop: i === 0 ? 0 : L.stepPadY, paddingBottom: L.stepPadY,
          },
            h("div", { alignItems: "baseline" },
              h("div", {
                fontFamily: DISPLAY, fontSize: ts(L.stepNumSize), letterSpacing: "0.08em", color: c.accent, marginRight: 14,
              }, n),
              h("div", {
                fontFamily: DISPLAY, fontSize: ts(L.stepTitleSize), letterSpacing: "0.04em", textTransform: "uppercase", color: "#FFFFFF",
              }, title),
            ),
            h("div", {
              marginTop: L.stepBodyGap, fontSize: ts(L.stepBodySize), lineHeight: 1.3, color: alpha(c.cream, 0.68),
            }, body),
          ), { kind: "rise", order: 5, offset: i * 5 })),
        ),
      ),

      demoSrc
        ? promoPhoneDemo(demoSrc, demoPoster, L.demoPhoneW, { kind: "slide", order: 4, dir: "right" })
        : breweryPlaceholderCarousel(b, L),
    ),

    h("div", {
      position: "absolute", left: L.sidePad, right: L.sidePad, bottom: L.bottomPad,
      alignItems: "center", justifyContent: "center", height: L.ctaH,
    },
      anim(h("div", {
        alignItems: "center", justifyContent: "center",
        backgroundColor: c.accent, padding: `${L.ctaPadY}px ${L.ctaPadX}px`, width: "100%",
      },
        h("div", {
          fontFamily: DISPLAY, fontSize: ts(L.ctaFontSize), letterSpacing: "0.1em", textTransform: "uppercase",
          color: c.primary_dark,
        }, "Download the free Hoppenings app  ·  Link in bio"),
      ), { kind: "pop", order: 8 }),
    ),
  );
}

const APP_FEATURES = [
  ["01", "Discover events", "See what's happening today and this weekend."],
  ["02", "Find breweries", "Every brewery near you, in one place."],
  ["03", "New beer releases", "Get notified when new beers hit the taps."],
  ["04", "Community", "Make new friends. Get outside."],
] as const;

function promoApp(b: Brand, s: Extract<SlideSpec, { kind: "promo" }>): El {
  const c = b.colors;
  const L = resolveAppPromoLayout(b.promoLayout?.app);
  const demoSrc = b.promoAssets?.demoApp;
  const demoPoster = b.promoAssets?.demoAppPoster;
  const phoneSrc = s.appImageData ?? b.appImageData;
  const phoneH = Math.round(L.phoneW * (demoSrc ? PROMO_DEMO_ASPECT : 1100 / 634));
  const leftW = WIDTH - L.sidePad * 2 - L.phoneW - L.colGap;

  // CSS padding cannot go negative — positive = inset, negative = margin shift (pull content up/out).
  const topInset = Math.max(0, L.topPad);
  const topShift = Math.min(0, L.topPad);
  const sideInset = Math.max(0, L.sidePad);
  const bottomInset = Math.max(0, L.bottomPad);

  const phoneEl = demoSrc
    ? promoPhoneDemo(demoSrc, demoPoster, L.phoneW, { kind: "slide", order: 4, dir: "right" })
    : phoneSrc
      ? anim({
        type: "img",
        props: {
          src: phoneSrc, width: L.phoneW, height: phoneH,
          style: { width: L.phoneW, height: phoneH, objectFit: "contain", flexShrink: 0 },
        },
      }, { kind: "slide", order: 4, dir: "right" })
      : anim(h("div", {
        width: L.phoneW, height: phoneH, flexShrink: 0, borderRadius: 36,
        backgroundColor: c.primary, alignItems: "center", justifyContent: "center",
        fontFamily: DISPLAY, fontSize: ts(42), color: c.accent, textTransform: "uppercase",
      }, "Hoppenings"), { kind: "slide", order: 4, dir: "right" });

  return h("div", {
    width: WIDTH, height: HEIGHT, flexDirection: "column",
    backgroundColor: c.primary_dark, color: "#FFFFFF", fontFamily: BODY,
    padding: `${topInset}px ${sideInset}px ${bottomInset + L.ctaH + L.bottomExtra}px ${sideInset}px`,
    position: "relative", overflow: "visible",
  },
    h("div", {
      flexGrow: 1, flexShrink: 1, minHeight: 0, width: "100%", flexDirection: "column",
      marginTop: topShift,
    },
      h("div", {
        flexShrink: 0, flexDirection: "column", fontFamily: DISPLAY,
        fontSize: ts(L.titleSize), lineHeight: 0.96, letterSpacing: "0.02em", textTransform: "uppercase",
      },
        anim(h("div", { color: "#FFFFFF" }, "The brewery scene"), { kind: "words", order: 0 }),
        anim(h("div", { color: c.accent, marginTop: L.titleLineGap }, "In your pocket"), { kind: "words", order: 1 }),
      ),

      h("div", {
        flexGrow: 1, alignItems: "flex-start", justifyContent: "space-between",
        marginTop: L.featuresAfterTitle, minHeight: 0,
      },
        h("div", {
          flexDirection: "column", width: leftW, flexShrink: 0, justifyContent: "flex-start",
        },
          ...APP_FEATURES.map(([n, title, body], i) => anim(h("div", {
            flexDirection: "column",
            paddingTop: i === 0 ? 0 : L.featurePadY, paddingBottom: L.featurePadY,
          },
            h("div", { alignItems: "baseline" },
              h("div", {
                fontFamily: DISPLAY, fontSize: ts(L.featureNumSize), letterSpacing: "0.08em", color: c.accent, marginRight: 14,
              }, n),
              h("div", {
                fontFamily: DISPLAY, fontSize: ts(L.featureTitleSize), letterSpacing: "0.04em", textTransform: "uppercase", color: "#FFFFFF",
              }, title),
            ),
            h("div", {
              marginTop: L.featureBodyGap, fontSize: ts(L.featureBodySize), lineHeight: 1.35, color: alpha(c.cream, 0.68),
            }, body),
          ), { kind: "rise", order: 4, offset: i * 5 })),
        ),
        phoneEl,
      ),
    ),

    h("div", {
      position: "absolute", left: L.sidePad, right: L.sidePad, bottom: L.bottomPad,
      flexDirection: "column", alignItems: "stretch",
    },
      anim(h("div", {
        alignItems: "center", justifyContent: "center", height: L.ctaH,
        fontFamily: DISPLAY, fontSize: ts(L.ctaFontSize), letterSpacing: "0.12em", textTransform: "uppercase",
        color: c.primary_dark, backgroundColor: c.accent, width: "100%",
      }, s.cta || "Get the app · Link in bio"), { kind: "pop", order: 7 }),
      anim(h("div", {
        marginTop: L.subCtaGap, fontSize: ts(L.subCtaSize), fontWeight: 600, letterSpacing: "0.14em",
        textTransform: "uppercase", color: alpha(c.cream, 0.7),
      }, "Free on iPhone and Android"), { kind: "fade", order: 8 }),
    ),
  );
}

function promo(b: Brand, s: Extract<SlideSpec, { kind: "promo" }>): El {
  return s.variant === "tap_tracker" ? promoTapTracker(b, s) : promoApp(b, s);
}

/** Day-arc chapter title card — full-bleed, giant display type, gold wipe. */
function chapter(b: Brand, s: Extract<SlideSpec, { kind: "chapter" }>): El {
  const c = b.colors;
  return h("div", {
    width: WIDTH, height: HEIGHT, flexDirection: "column",
    justifyContent: "center", alignItems: "flex-start",
    backgroundColor: c.primary_dark, color: "#FFFFFF", fontFamily: BODY,
    padding: `80px ${PAD}px 96px ${PAD}px`,
  },
    anim(h("div", {
      fontWeight: 700, fontSize: ts(28), letterSpacing: "0.18em",
      textTransform: "uppercase", color: alpha(c.cream, 0.72),
    }, s.dateEyebrow), { kind: "fade", order: 0 }),
    anim(goldRule(b, 140), { kind: "wipe", order: 1 }),
    anim(h("div", {
      marginTop: 36, fontFamily: DISPLAY, fontSize: ts(120), lineHeight: 0.98,
      letterSpacing: "0.02em", textTransform: "uppercase", color: "#FFFFFF",
      maxWidth: WIDTH - PAD * 2,
    }, s.title), { kind: "words", order: 2 }),
    s.subtitle
      ? anim(h("div", {
        marginTop: 28, fontFamily: DISPLAY, fontSize: ts(42), lineHeight: 1.1,
        letterSpacing: "0.06em", textTransform: "uppercase", color: c.accent,
      }, s.subtitle), { kind: "fade", order: 3 })
      : null,
  );
}

export function renderSlideElement(b: Brand, s: SlideSpec): El {
  switch (s.kind) {
    case "cover": return cover(b, s);
    case "chapter": return chapter(b, s);
    case "featured": return featured(b, s);
    case "list": return list(b, s);
    case "end": return end(b, s);
    case "promo": return promo(b, s);
    case "static":
      // Should not be rendered through Satori — render-post inserts the URL directly.
      return h("div", { width: WIDTH, height: HEIGHT, backgroundColor: b.colors.primary_dark });
  }
}

