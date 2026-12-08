/** Draft build modes: daily / custom range / legacy weekend (Fri–Sun) / week (Mon–Thu). */

export type DraftFormat = "daily" | "range" | "weekend" | "week";

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export const DRAFT_FORMATS: DraftFormat[] = ["daily", "range", "weekend", "week"];

function toUtc(d: string): Date {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

function ymd(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function addDays(d: string, n: number): string {
  const dt = toUtc(d);
  dt.setUTCDate(dt.getUTCDate() + n);
  return ymd(dt);
}

function dow(d: string): number {
  return toUtc(d).getUTCDay();
}

function fmt(d: string, opts: Intl.DateTimeFormatOptions): string {
  return toUtc(d).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
}

/** Inclusive YYYY-MM-DD list from start→end (capped at 31 days). */
export function datesBetween(start: string, end: string): string[] {
  if (!YMD.test(start) || !YMD.test(end)) return YMD.test(start) ? [start] : [];
  let from = start;
  let to = end;
  if (from > to) [from, to] = [to, from];
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    out.push(d);
    if (out.length >= 31) break;
  }
  return out;
}

/**
 * Stored format: `daily` | `range:YYYY-MM-DD` | legacy `weekend` | `week`.
 * Also accepts plain `range` (end falls back to post_date / body end_date).
 */
export function parseStoredDraftFormat(raw: unknown): {
  kind: DraftFormat;
  endDate: string | null;
} {
  const v = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (v === "weekend" || v === "week" || v === "daily") return { kind: v, endDate: null };
  if (v === "range") return { kind: "range", endDate: null };
  const m = /^range:(\d{4}-\d{2}-\d{2})$/.exec(v);
  if (m) return { kind: "range", endDate: m[1] };
  return { kind: "daily", endDate: null };
}

/** @deprecated Prefer parseStoredDraftFormat — kept for call sites that only need the kind. */
export function parseDraftFormat(raw: unknown): DraftFormat {
  return parseStoredDraftFormat(raw).kind;
}

export function encodeDraftFormat(start: string, end: string): string {
  const dates = datesBetween(start, end);
  if (dates.length <= 1) return "daily";
  return `range:${dates[dates.length - 1]}`;
}

/** Snap legacy weekend/week anchors; daily/range keep the picked date. */
export function snapDraftDate(format: DraftFormat, date: string): string {
  if (format === "daily" || format === "range") return date;
  const day = dow(date);
  if (format === "weekend") {
    if (day === 5) return date;
    if (day === 6) return addDays(date, -1);
    if (day === 0) return addDays(date, -2);
    return addDays(date, 5 - day);
  }
  if (day === 1) return date;
  if (day === 0) return addDays(date, -6);
  return addDays(date, 1 - day);
}

export function draftDatesFor(
  format: DraftFormat,
  anchor: string,
  endDate?: string | null,
): string[] {
  const start = snapDraftDate(format, anchor);
  if (format === "daily") return [start];
  if (format === "range") {
    const end = endDate && YMD.test(endDate) ? endDate : start;
    return datesBetween(start, end);
  }
  if (format === "weekend") return [start, addDays(start, 1), addDays(start, 2)];
  return [start, addDays(start, 1), addDays(start, 2), addDays(start, 3)];
}

function monthDaySpan(first: string, last: string): string {
  const a = fmt(first, { month: "short", day: "numeric" });
  const bDay = toUtc(last).getUTCDate();
  if (first.slice(0, 7) === last.slice(0, 7)) return `${a}–${bDay}`;
  return `${a} – ${fmt(last, { month: "short", day: "numeric" })}`;
}

export interface DraftPeriod {
  format: DraftFormat;
  /** Stored as social_posts.post_date (range start). */
  anchor: string;
  dates: string[];
  /** "Saturday, November 28, 2026" or "November 28–30, 2026" */
  long: string;
  /** "today" | "this weekend" | "this week" | short span — for captions / cover copy */
  when: string;
  /** Cover slide eyebrow, e.g. "FRI–SUN · NOV 28–30" */
  coverEyebrow: string;
  /** Featured slide eyebrow, e.g. "FRI–SUN · NOV 28–30" */
  dateEyebrow: string;
}

/**
 * Resolve the draft period from a stored format (+ optional end_date override for new builds).
 * `date` is always the range start / post_date.
 */
export function resolveDraftPeriod(
  formatRaw: unknown,
  date: string,
  endDateOverride?: string | null,
): DraftPeriod {
  const parsed = parseStoredDraftFormat(formatRaw);
  const format = parsed.kind;
  const endHint = endDateOverride ?? parsed.endDate;
  const anchor = snapDraftDate(format, date);
  const dates = draftDatesFor(format, anchor, endHint ?? anchor);
  const first = dates[0];
  const last = dates[dates.length - 1];

  if (dates.length === 1) {
    const long = fmt(first, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    const short = fmt(first, { weekday: "short", month: "short", day: "numeric" }); // "Sat, Nov 21"
    const weekday = fmt(first, { weekday: "long" });
    const monthDay = short.split(", ")[1] ?? short;
    return {
      format,
      anchor,
      dates,
      long,
      when: "today",
      coverEyebrow: `${weekday.toUpperCase()} · ${monthDay.toUpperCase()}`,
      dateEyebrow: short.replace(",", " ·").toUpperCase(),
    };
  }

  const span = monthDaySpan(first, last);
  const year = fmt(last, { year: "numeric" });

  if (format === "weekend") {
    return {
      format,
      anchor,
      dates,
      long: `Friday–Sunday, ${span}, ${year}`,
      when: "this weekend",
      coverEyebrow: `FRI–SUN · ${span.toUpperCase()}`,
      dateEyebrow: `FRI–SUN · ${span.toUpperCase()}`,
    };
  }

  if (format === "week") {
    return {
      format,
      anchor,
      dates,
      long: `Monday–Thursday, ${span}, ${year}`,
      when: "this week",
      coverEyebrow: `MON–THU · ${span.toUpperCase()}`,
      dateEyebrow: `MON–THU · ${span.toUpperCase()}`,
    };
  }

  // Custom range (and any other multi-day)
  const firstWd = fmt(first, { weekday: "short" }).toUpperCase();
  const lastWd = fmt(last, { weekday: "short" }).toUpperCase();
  return {
    format,
    anchor,
    dates,
    long: `${span}, ${year}`,
    when: span,
    coverEyebrow: `${firstWd}–${lastWd} · ${span.toUpperCase()}`,
    dateEyebrow: `${firstWd}–${lastWd} · ${span.toUpperCase()}`,
  };
}

/** Prefixed weekday short for multi-day item time labels ("Thu · 6 PM"). */
export function dayPrefix(date: string): string {
  return fmt(date, { weekday: "short" });
}

/** "Thu · 6 PM" for multi-day posts; daily keeps the bare time. */
export function withDayPrefix(timeLabel: string, date: string | null | undefined, multiDay: boolean): string {
  if (!multiDay || !date || !timeLabel) return timeLabel;
  const prefix = dayPrefix(date);
  // Don't double-prefix if an override already starts with the weekday.
  if (new RegExp(`^${prefix}\\s*·`, "i").test(timeLabel.trim())) return timeLabel;
  return `${prefix} · ${timeLabel}`;
}
