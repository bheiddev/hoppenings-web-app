import { formatDate } from "./events.ts";

// Pure slide planning: turns post items into an ordered list of slide specs.
// Day arc: cover → New releases → Morning → Afternoon → Evening → Late night → promos.
// Instagram carousels max out at 10 slides: 1 cover + middle (items + chapters) + 2 promos.

export const MAX_SLIDES = 10; // Instagram carousel limit via the API

// Kept for anything else that still imports them; slides no longer use list layouts.
export const ITEMS_PER_SLIDE = 5;
export const PER_SLIDE: Record<"event" | "release" | "deal", number> = { release: 5, event: 4, deal: 4 };

export type SlideItemType = "event" | "release" | "deal";

export type DaypartId = "releases" | "morning" | "afternoon" | "evening" | "late_night";

export interface SlideItem {
  type: SlideItemType;
  time: string;               // "6 PM", "4–6 PM", "New release"
  title: string;
  brewery: string;
  price: string | null;       // "$10" or null
  meta?: string | null;       // releases: "Hazy IPA · 6.5% ABV"
  blurb?: string | null;      // events + happy hours: one-line description
  description?: string | null;
  /** Clock time for dayparting ("HH:MM:SS"); null = all-day / release. */
  sort_time?: string | null;
  /** Occurrence YYYY-MM-DD for chronological ordering across multi-day drafts. */
  sort_date?: string | null;
  // render-post resolves URLs; render-slide fetches them into imageData.
  image?: { url: string; fallback_url: string } | null;
  imageData?: string | null; // data: URI, set by render-slide just before rendering
}

/** @deprecated Prefer day-arc order via pickSlideItems / planSlides. */
export const DISPLAY_ORDER: SlideItemType[] = ["release", "event", "deal"];
/** Who gets a slot first when there isn't room for everything. */
export const PRIORITY_ORDER: SlideItemType[] = ["release", "event", "deal"];
/** Fallback event cap when nothing is starred. Starred-only posts ignore this. */
export const MAX_EVENTS = 3;

export const SECTION_HEADINGS: Record<SlideItemType, string> = {
  event: "Events",
  release: "New releases",
  deal: "Happy hours",
};

/** Eyebrow label on each item slide (starred items say "Featured" instead). */
export const ITEM_LABELS: Record<SlideItemType, string> = {
  event: "Event",
  release: "Beer release",
  deal: "Happy hour",
};

/** Day-arc chapter titles (also used as featured labels for timed items). */
export const DAYPART_META: Record<DaypartId, { title: string; label: string }> = {
  releases: { title: "Fresh pours", label: "Beer release" },
  morning: { title: "Day start", label: "Day start" },
  afternoon: { title: "Midday", label: "Midday" },
  evening: { title: "Tonight", label: "Tonight" },
  late_night: { title: "After dark", label: "After dark" },
};

export const DAYPART_ORDER: DaypartId[] = [
  "releases",
  "morning",
  "afternoon",
  "evening",
  "late_night",
];

/** A small photo card on the cover, teasing one of the item slides ahead. */
export interface CoverPreview {
  itemId?: string;            // social_post_items.id (render-post attaches the photo)
  type: SlideItemType;
  label: string;              // "New beer", "Event", "Happy hour"
  title: string;
  time: string;
  brewery: string;
  description?: string | null; // shown on the hero card
  image?: { url: string; fallback_url: string } | null;
  imageData?: string | null;  // data: URI, set by render-slide just before rendering
}
export const COVER_PREVIEWS = 5; // 1 hero + up to 4 in the "Also today" list
/** Also-today rows on the cover (fits above the CTA with tighter row padding). */
export const COVER_LIST = 4;
export const PREVIEW_LABELS: Record<SlideItemType, string> = {
  event: "Event",
  release: "New beer",
  deal: "Happy hour",
};

export type SlideSpec =
  | {
    kind: "cover";
    dateEyebrow: string;  // "SATURDAY · NOV 21"
    city: string;
    statLine: string;     // "14 events · 3 new releases · 5 happy hours"
    itemCount?: number;   // total included items, for the "N things today" badge
    previews?: CoverPreview[]; // [hero, ...short list]; only the hero gets a photo
    moreCount?: number;   // item slides not shown on the cover
  }
  | {
    kind: "chapter";      // day-arc title card between groups
    daypart: DaypartId;
    title: string;
    subtitle?: string | null;
    dateEyebrow: string;
  }
  | {
    kind: "featured";     // one item, photo on top + text below
    n: number;            // 1-based, across all item slides
    of: number;
    label?: string;       // daypart / "Beer release" / "Featured"
    itemId?: string;      // social_post_items.id (render-post uses it to attach the photo)
    dateEyebrow: string;
    item: SlideItem;
  }
  | {
    // No longer produced by planSlides; kept so older code still type-checks.
    kind: "list";
    section: SlideItemType;
    heading: string;
    dateEyebrow: string;
    page: number;
    pages: number;
    items: SlideItem[];
    moreCount: number;
  }
  | { kind: "end"; city: string; cta: string; handle: string }
  /** Animated promo (Tap Tracker / app CTA). Replaces static PNGs so reels can animate. */
  | {
    kind: "promo";
    variant: "tap_tracker" | "app";
    city: string;
    cta: string;
    handle: string;
    /** End/app promo phone mockup as data: URI (set by render-slide). */
    appImageData?: string | null;
  }
  /** Legacy one-off campaign image (JPEG/PNG URL). Prefer `promo` templates. */
  | { kind: "static"; url: string };

export interface PlanInput {
  postDate: string;
  city: string | null;
  coverLine: string | null;
  items: (SlideItem & { id: string })[]; // included only, in display order
  featuredIds: string[];                 // starred items, shown first
  cta: string;
  handle: string;
  /** Number of static promo slides render-post will append (replaces the rendered end slide). */
  staticTail?: number;
  /** Override cover long eyebrow (e.g. weekend/week ranges). */
  coverEyebrow?: string | null;
  /** Override featured-slide short eyebrow. */
  dateEyebrow?: string | null;
  /** Fallback cover stat when coverLine is empty ("today" | "this weekend" | …). */
  whenWord?: string | null;
}

/** How many featured item slides fit after the cover and the end/promo slides. */
export function itemSlots(staticTail?: number): number {
  const tail = staticTail && staticTail > 0 ? staticTail : 1; // promo slides, or the end slide
  return Math.max(0, MAX_SLIDES - 1 - tail);
}

/** Hour 0–23 from "HH:MM:SS" / "HH:MM"; null if unparseable. */
export function hourFromSortTime(sortTime: string | null | undefined): number | null {
  if (!sortTime) return null;
  const m = String(sortTime).trim().match(/^(\d{1,2})(?::\d{2})?/);
  if (!m) return null;
  const h = Number(m[1]);
  if (!Number.isFinite(h) || h < 0 || h > 23) return null;
  return h;
}

/** Map an item onto the day-arc chapter. Releases always lead; untimed non-releases → evening. */
export function daypartOf(item: { type: SlideItemType; sort_time?: string | null }): DaypartId {
  if (item.type === "release") return "releases";
  const hour = hourFromSortTime(item.sort_time ?? null);
  if (hour === null) return "evening";
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  if (hour < 21) return "evening";
  return "late_night";
}

function compareArcItems<T extends { title: string; sort_time?: string | null }>(a: T, b: T): number {
  const ta = a.sort_time ?? "";
  const tb = b.sort_time ?? "";
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.title.localeCompare(b.title);
}

type ChronoItem = {
  type: SlideItemType;
  title: string;
  sort_time?: string | null;
  sort_date?: string | null;
};

/** Effective clock for chrono sort: releases without a time lead the day; other untimed trail. */
function chronoTime(item: ChronoItem): string {
  if (item.sort_time) return item.sort_time;
  return item.type === "release" ? "00:00:00" : "23:59:59";
}

/** Sort by occurrence date, then time (releases early, other untimed late), then title. */
export function orderChronological<T extends ChronoItem>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const da = a.sort_date ?? "";
    const db = b.sort_date ?? "";
    if (da !== db) return da < db ? -1 : 1;
    const ta = chronoTime(a);
    const tb = chronoTime(b);
    if (ta !== tb) return ta < tb ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}

/** @deprecated Prefer orderChronological — kept for reel daypart helpers. */
export function orderForDayArc<T extends { type: SlideItemType; title: string; sort_time?: string | null }>(
  items: T[],
): T[] {
  const buckets: Record<DaypartId, T[]> = {
    releases: [],
    morning: [],
    afternoon: [],
    evening: [],
    late_night: [],
  };
  for (const item of items) buckets[daypartOf(item)].push(item);
  for (const id of DAYPART_ORDER) buckets[id].sort(compareArcItems);
  return DAYPART_ORDER.flatMap((id) => buckets[id]);
}

/**
 * Which items get their own slide, in chronological order.
 * Starred items are preferred for slot allocation; leftover middle slots fill with
 * other included items so cover + items + 2 promos still targets 10 slides.
 * Final slide order is always chronological (date → time).
 */
export function pickSlideItems<
  T extends {
    id: string;
    type: SlideItemType;
    title: string;
    sort_time?: string | null;
    sort_date?: string | null;
  },
>(
  items: T[],
  featuredIds: string[],
  staticTail?: number,
): T[] {
  const starred = new Set(featuredIds);
  const slots = itemSlots(staticTail);
  const ofType = (t: SlideItemType) => items.filter((i) => i.type === t);

  let chosen: T[];
  if (starred.size > 0) {
    const lead = orderChronological(items.filter((i) => starred.has(i.id)));
    if (lead.length >= slots) {
      chosen = lead.slice(0, slots);
    } else {
      const leadIds = new Set(lead.map((i) => i.id));
      const rest = orderChronological(items.filter((i) => !leadIds.has(i.id)));
      chosen = [...lead, ...rest].slice(0, slots);
    }
  } else {
    // Prefer releases + a few events + deals, then chrono-sort and cap.
    const candidates = [
      ...ofType("release"),
      ...ofType("event").slice(0, MAX_EVENTS),
      ...ofType("deal"),
    ];
    const seen = new Set<string>();
    const unique = candidates.filter((i) => {
      if (seen.has(i.id)) return false;
      seen.add(i.id);
      return true;
    });
    if (unique.length < slots) {
      for (const i of ofType("event")) {
        if (seen.has(i.id)) continue;
        seen.add(i.id);
        unique.push(i);
        if (unique.length >= slots) break;
      }
    }
    chosen = unique.slice(0, slots);
  }

  return orderChronological(chosen);
}

/**
 * Greedy fill: items + chapter title cards share the middle-slot budget.
 * Returns ordered items that fit once chapter cards are reserved.
 */
export function pickDayArcWithChapters<
  T extends { id: string; type: SlideItemType; title: string; sort_time?: string | null },
>(
  candidates: T[],
  slots: number,
): { items: T[]; groups: { daypart: DaypartId; items: T[] }[] } {
  const ordered = orderForDayArc(candidates);
  const byPart: Record<DaypartId, T[]> = {
    releases: [],
    morning: [],
    afternoon: [],
    evening: [],
    late_night: [],
  };
  for (const item of ordered) byPart[daypartOf(item)].push(item);

  let left = slots;
  const groups: { daypart: DaypartId; items: T[] }[] = [];
  const items: T[] = [];

  for (const daypart of DAYPART_ORDER) {
    const pool = byPart[daypart];
    if (!pool.length) continue;
    if (left < 2) break; // need chapter + at least one item
    left -= 1; // chapter card
    const taken: T[] = [];
    for (const item of pool) {
      if (left <= 0) break;
      taken.push(item);
      items.push(item);
      left -= 1;
    }
    if (taken.length) groups.push({ daypart, items: taken });
  }

  return { items, groups };
}

export function planSlides(p: PlanInput): SlideSpec[] {
  const d = formatDate(p.postDate);
  const city = p.city ?? "Colorado Springs";
  const dateEyebrow = (p.dateEyebrow?.trim() || d.short.replace(",", " ·")).toUpperCase(); // "SAT · NOV 21"
  const longEyebrow = (p.coverEyebrow?.trim() ||
    `${d.weekday.toUpperCase()} · ${d.short.split(", ")[1].toUpperCase()}`); // "SATURDAY · NOV 21"
  const when = p.whenWord?.trim() || "today";

  const starred = new Set(p.featuredIds);
  // Chronological order (date → time); no chapter title cards.
  const shown = pickSlideItems(p.items, p.featuredIds, p.staticTail);

  // Cover hero: a beer release always wins when there is one; otherwise the top starred event
  // (the AI's best pick), else the top event. The "Also today" list mixes types, in arc order.
  const hero = shown.find((i) => i.type === "release") ??
    shown.find((i) => i.type === "event" && starred.has(i.id)) ?? shown.find((i) => i.type === "event") ?? shown[0];
  const others = shown.filter((i) => i !== hero);
  const listIds = new Set<string>();
  for (const t of DISPLAY_ORDER) {
    const first = others.find((i) => i.type === t);
    if (first && listIds.size < COVER_LIST) listIds.add(first.id);
  }
  for (const i of others) if (listIds.size < COVER_LIST) listIds.add(i.id);
  const toPreview = (i: SlideItem & { id: string }): CoverPreview => ({
    itemId: i.id, type: i.type, label: PREVIEW_LABELS[i.type],
    title: i.title, time: i.time, brewery: i.brewery, image: null,
    description: i.description ?? i.blurb ?? null,
  });
  const previews: CoverPreview[] = hero
    ? [toPreview(hero), ...others.filter((i) => listIds.has(i.id)).map(toPreview)]
    : [];

  const slides: SlideSpec[] = [{
    kind: "cover",
    dateEyebrow: longEyebrow,
    city,
    statLine: p.coverLine || `${p.items.length} things happening ${when}`,
    itemCount: p.items.length,
    previews,
    moreCount: Math.max(0, shown.length - previews.length),
  }];

  shown.forEach((item, i) => {
    slides.push({
      kind: "featured",
      n: i + 1,
      of: shown.length,
      label: ITEM_LABELS[item.type],
      itemId: item.id,
      dateEyebrow,
      item: strip(item, true),
    });
  });

  if (!(p.staticTail && p.staticTail > 0)) slides.push({ kind: "end", city, cta: p.cta, handle: p.handle });
  // Daypart titles belong on the reel Next handoff — never as carousel slides.
  return slides.filter((s) => s.kind !== "chapter");
}

function strip(i: SlideItem, withImage = false): SlideItem {
  return {
    type: i.type, time: i.time, title: i.title, brewery: i.brewery, price: i.price,
    meta: i.meta ?? null, blurb: i.blurb ?? null, description: i.description ?? null,
    sort_time: i.sort_time ?? null,
    sort_date: i.sort_date ?? null,
    ...(withImage ? { image: i.image ?? null } : {}),
  };
}
