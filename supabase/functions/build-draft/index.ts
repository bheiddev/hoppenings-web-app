// POST { date?: "YYYY-MM-DD", end_date?: "YYYY-MM-DD", city?: string, format?: "daily"|"range"|… }
//   → finds inventory, curates with Haiku, creates a draft post. Does NOT render.
//     Instagram caption is left empty — use caption_only after render.
// POST { post_id: string }
//   → rebuilds an existing draft from the admin's included/featured marks
//     (order + cover). Does NOT rewrite the Instagram caption.
// POST { post_id: string, caption_only: true }
//   → regenerates the Instagram caption from current included/featured items
//     (post-render step for brewery tagging).
import { adminClient, HttpError, json, serve, todayInTz } from "../_shared/common.ts";
import {
  dayPrefix,
  encodeDraftFormat,
  resolveDraftPeriod,
  withDayPrefix,
} from "../_shared/draftRange.ts";
import {
  type EventRow,
  breweryHandle,
  breweryName,
  formatDate,
  formatTime,
  eventIncludedInContentAdmin,
  occursOn,
} from "../_shared/events.ts";
import {
  type DayItem,
  coverLine,
  dealItemsForDay,
  dealToItem,
  eventItemsForDay,
  releaseItemsForDay,
  releaseToItem,
} from "../_shared/items.ts";
import {
  CAPTION_ITEMS,
  type Curation,
  captionDeterministic,
  captionWithLlm,
  curateWithLlm,
  curateDeterministic,
  finalizeTags,
  rankItems,
} from "../_shared/llm.ts";
import { promoSlides } from "../_shared/promos.ts";
import { pickSlideItems } from "../_shared/slides.ts";

const RELEASE_SELECT = "*, " +
  "b1:breweries!beer_releases_brewery_id_fkey(*), " +
  "b2:breweries!beer_releases_brewery_id2_fkey(*), " +
  "b3:breweries!beer_releases_brewery_id3_fkey(*)";

const ITEMS_SELECT =
  "*, events_base(*, breweries(*)), " +
  "beer_releases_base(*, b1:breweries!beer_releases_brewery_id_fkey(*), " +
  "b2:breweries!beer_releases_brewery_id2_fkey(*), b3:breweries!beer_releases_brewery_id3_fkey(*)), " +
  "happy_hour_deals(*, breweries(*))";

function mergeItems(periodDates: string[], gather: (date: string) => DayItem[]): DayItem[] {
  const byKey = new Map<string, DayItem>();
  for (const date of periodDates) {
    const prefix = periodDates.length > 1 ? dayPrefix(date) : null;
    for (const item of gather(date)) {
      if (byKey.has(item.key)) continue;
      byKey.set(item.key, {
        ...item,
        sort_date: date,
        time_label: prefix ? `${prefix} · ${item.time_label}` : item.time_label,
      });
    }
  }
  return [...byKey.values()];
}

// deno-lint-ignore no-explicit-any
function occurrenceDate(type: string, source: any, periodDates: string[]): string | null {
  if (!periodDates.length) return null;
  if (type === "release") {
    const d = source?.release_date as string | null | undefined;
    return d && periodDates.includes(d) ? d : periodDates[0];
  }
  if (type === "deal") {
    const dated = source?.deal_date as string | null | undefined;
    if (dated && periodDates.includes(dated)) return dated;
    const want = String(source?.day_of_week ?? "").trim().toLowerCase();
    if (want) {
      const hit = periodDates.find((d) => formatDate(d).weekday.toLowerCase() === want);
      if (hit) return hit;
    }
    return periodDates[0];
  }
  if (type === "event" && source) {
    const hit = periodDates.find((d) => occursOn(source as EventRow, d));
    if (hit) return hit;
    const base = source.event_date as string | null | undefined;
    return base && periodDates.includes(base) ? base : periodDates[0];
  }
  return periodDates[0];
}

// deno-lint-ignore no-explicit-any
function rowToDayItem(r: any, postDate: string, periodDates: string[]): DayItem | null {
  const type = r.item_type ?? "event";
  const multiDay = periodDates.length > 1;
  let day: DayItem | null = null;
  // deno-lint-ignore no-explicit-any
  let source: any = null;

  if (type === "release" && r.beer_releases_base) {
    source = r.beer_releases_base;
    const rel = source;
    const primary = rel.b1 ?? rel.b2 ?? rel.b3 ?? null;
    day = releaseToItem(rel);
    if (primary) day = { ...day, brewery: breweryName(primary), brewery_handle: breweryHandle(primary) };
  } else if (type === "deal" && r.happy_hour_deals) {
    source = r.happy_hour_deals;
    day = dealToItem(source, postDate);
  } else if (type === "event" && r.events_base) {
    source = r.events_base;
    const e = source;
    day = {
      key: `event:${e.id}`,
      type: "event",
      id: e.id,
      brewery_id: e.brewery_id,
      brewery: breweryName(e.breweries),
      brewery_handle: breweryHandle(e.breweries),
      title: e.title,
      sort_time: e.start_time,
      time_label: formatTime(e.start_time),
      meta: null,
      description: e.description ?? null,
      cost: Number(e.cost ?? 0) || 0,
      recurring: !!(e.is_recurring || e.is_recurring_biweekly || e.is_recurring_monthly),
      featured_by_brewery: !!e.featured,
    };
  }
  if (!day) return null;

  const occ = occurrenceDate(type, source, periodDates);
  const rawTime = r.time_override || day.time_label;
  const time_label = r.time_override
    ? rawTime
    : withDayPrefix(rawTime, occ, multiDay);
  day = { ...day, sort_date: occ ?? periodDates[0] ?? postDate };

  return {
    ...day,
    title: r.title_override || day.title,
    time_label,
    brewery: r.brewery_override || day.brewery,
    description: r.description_override || day.description,
  };
}

serve(async (req) => {
  const body = await req.json().catch(() => ({}));
  const postId: string | undefined = typeof body.post_id === "string" ? body.post_id : undefined;
  const captionOnly = body.caption_only === true;

  if (postId && captionOnly) {
    return await buildCaptionOnly(postId);
  }
  if (postId) {
    return await rebuildFromAdminMarks(postId);
  }

  const rawDate: string = body.date ?? todayInTz();
  const rawEnd: string | undefined =
    typeof body.end_date === "string" ? body.end_date : undefined;
  const city: string = body.city ?? "Colorado Springs";
  const ownerBreweryId: string | null =
    typeof body.brewery_id === "string" && body.brewery_id.trim()
      ? body.brewery_id.trim()
      : null;
  const ownerBreweryIds: string[] = Array.isArray(body.brewery_ids)
    ? [...new Set(
      (body.brewery_ids as unknown[])
        .filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id.trim()))
        .map((id) => id.trim()),
    )]
    : ownerBreweryId
    ? [ownerBreweryId]
    : [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) throw new HttpError(400, "date must be YYYY-MM-DD");
  if (rawEnd && !/^\d{4}-\d{2}-\d{2}$/.test(rawEnd)) {
    throw new HttpError(400, "end_date must be YYYY-MM-DD");
  }
  if (ownerBreweryId && !/^[0-9a-f-]{36}$/i.test(ownerBreweryId)) {
    throw new HttpError(400, "brewery_id must be a uuid");
  }

  // Prefer explicit start/end from the admin UI; fall back to legacy format presets.
  const format =
    rawEnd != null
      ? encodeDraftFormat(rawDate, rawEnd)
      : String(body.format ?? body.range ?? "daily");
  const period = resolveDraftPeriod(format, rawDate, rawEnd ?? null);
  const { anchor: date, dates: periodDates } = period;
  const lastDate = periodDates[periodDates.length - 1];
  const weekdays = [...new Set(periodDates.map((d) => formatDate(d).weekday))];

  const db = adminClient();

  // deno-lint-ignore no-explicit-any
  async function fetchAll(build: (from: number, to: number) => any, label: string) {
    // deno-lint-ignore no-explicit-any
    const rows: any[] = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await build(from, from + pageSize - 1);
      if (error) throw new HttpError(500, `${label} query failed: ${error.message}`);
      rows.push(...(data ?? []));
      if (!data || data.length < pageSize) break;
    }
    return rows;
  }

  const dateInList = periodDates.join(",");
  const weekdayInList = weekdays.join(",");

  const [eventRowsRaw, releaseRowsRaw, dealRowsRaw] = await Promise.all([
    fetchAll((a, b) =>
      db.from("events_base").select("*, breweries(*)")
        .or(
          `event_date.in.(${dateInList}),and(event_date.lte.${lastDate},or(is_recurring.is.true,is_recurring_biweekly.is.true,is_recurring_monthly.is.true))`,
        )
        .range(a, b), "Event"),
    fetchAll((a, b) =>
      db.from("beer_releases_base").select(RELEASE_SELECT)
        .in("release_date", periodDates)
        .range(a, b), "Beer release"),
    fetchAll((a, b) => {
      let q = db.from("happy_hour_deals").select("*, breweries(*)")
        .or(
          `deal_date.in.(${dateInList}),and(deal_date.is.null,day_of_week.in.(${weekdayInList}))`,
        );
      if (ownerBreweryIds.length === 1) q = q.eq("brewery_id", ownerBreweryIds[0]);
      else if (ownerBreweryIds.length > 1) q = q.in("brewery_id", ownerBreweryIds);
      return q.range(a, b);
    }, "Happy hour"),
  ]);

  // deno-lint-ignore no-explicit-any
  const matchesBrewery = (row: any): boolean => {
    if (ownerBreweryIds.length === 0) return true;
    return ownerBreweryIds.some((id) =>
      row?.brewery_id === id || row?.brewery_id2 === id || row?.brewery_id3 === id
    );
  };

  const today = todayInTz();
  const eventRows = (eventRowsRaw as EventRow[]).filter(
    (row) => matchesBrewery(row) && eventIncludedInContentAdmin(row, today),
  );
  const releaseRows = releaseRowsRaw.filter(matchesBrewery);
  const dealRows = dealRowsRaw;

  // Staff brewery drafts skip city filter so location labels don't drop matches.
  const cityFilter = ownerBreweryIds.length > 0 ? null : city;
  const items: DayItem[] = mergeItems(periodDates, (d) => [
    ...eventItemsForDay(eventRows, d, cityFilter),
    ...releaseItemsForDay(releaseRows, d, cityFilter),
    ...dealItemsForDay(dealRows, d, cityFilter),
  ]);
  if (items.length === 0) {
    const scope = periodDates.length === 1 ? date : `${periodDates[0]}–${lastDate}`;
    const who = ownerBreweryIds.length > 0 ? "this brewery" : city;
    return json({ error: `Nothing found for ${who} on ${scope}` }, 404);
  }

  const periodCtx = { long: period.long, when: period.when };

  let curation: Curation;
  let usedLlm = false;
  let warning: string | null = null;
  try {
    curation = await curateWithLlm(items, date, city, periodCtx);
    usedLlm = true;
  } catch (e) {
    warning = `LLM curation failed, used deterministic fallback: ${(e as Error).message}`;
    curation = curateDeterministic(items, date, city, periodCtx);
  }

  const byKey = new Map(items.map((i) => [i.key, i]));
  const includedItems = rankItems(
    curation.ordered_keys.map((k) => byKey.get(k)!).filter(Boolean),
    curation.featured_keys,
  );

  const { data: brand } = await db
    .from("brand_profiles").select("id, promo_slides, promo_slide_urls").eq("is_default", true).limit(1).maybeSingle();

  // Caption is a separate post-render step (Build Caption) so admins can finalize
  // featured content first. Leave empty here.
  curation.caption = "";

  const insertRow: Record<string, unknown> = {
    format,
    city,
    post_date: date,
    status: "draft",
    caption: "",
    cover_line: coverLine(includedItems),
    brand_profile_id: brand?.id ?? null,
    used_llm: usedLlm,
    error: warning,
  };
  if (ownerBreweryId) insertRow.owner_brewery_id = ownerBreweryId;

  const { data: post, error: postErr } = await db
    .from("social_posts")
    .insert(insertRow)
    .select()
    .single();
  if (postErr) {
    if (ownerBreweryId && /owner_brewery_id|schema cache|column/i.test(postErr.message)) {
      throw new HttpError(
        500,
        "Brewery drafts aren’t fully set up yet. Please contact Hoppenings support.",
      );
    }
    throw new HttpError(500, `Insert post failed: ${postErr.message}`);
  }

  const included = new Set(curation.ordered_keys);
  const featured = new Set(curation.featured_keys);
  const ordered = [...includedItems, ...rankItems(items.filter((i) => !included.has(i.key)))];
  const rows = ordered.map((it, position) => ({
    post_id: post.id,
    item_type: it.type,
    event_id: it.type === "event" ? it.id : null,
    release_id: it.type === "release" ? Number(it.id) : null,
    deal_id: it.type === "deal" ? it.id : null,
    position,
    included: included.has(it.key),
    featured: featured.has(it.key),
    short_description: curation.blurbs[it.key] ?? null,
  }));
  const { error: itemsErr } = await db.from("social_post_items").insert(rows);
  if (itemsErr) throw new HttpError(500, `Insert items failed: ${itemsErr.message}`);

  const count = (t: string) => items.filter((i) => i.type === t).length;
  return json({
    post_id: post.id,
    date,
    dates: periodDates,
    format,
    city,
    found: { events: count("event"), releases: count("release"), deals: count("deal") },
    events_found: items.length,
    included: includedItems.length,
    used_llm: usedLlm,
    warning,
  });
});

type ResolvedItem = { r: Record<string, unknown>; day: DayItem };

async function loadResolvedItems(postId: string, date: string, periodDates: string[]) {
  const db = adminClient();
  const { data: rows, error: itemsErr } = await db
    .from("social_post_items")
    .select(ITEMS_SELECT)
    .eq("post_id", postId)
    .order("position", { ascending: true });
  if (itemsErr) throw new HttpError(500, itemsErr.message);
  if (!rows?.length) throw new HttpError(400, "Post has no items");

  // deno-lint-ignore no-explicit-any
  const resolved = (rows as any[])
    .map((r) => {
      const day = rowToDayItem(r, date, periodDates);
      return day ? { r, day } : null;
    })
    .filter(Boolean) as ResolvedItem[];

  const includedRaw = resolved.filter(({ r }) => r.included !== false).map(({ day }) => day);
  if (includedRaw.length === 0) {
    throw new HttpError(400, "Include at least one item");
  }

  const featuredKeys = resolved
    .filter(({ r }) => r.included !== false && r.featured)
    .sort((a, b) => Number(a.r.position ?? 0) - Number(b.r.position ?? 0))
    .map(({ day }) => day.key);

  const includedItems = rankItems(includedRaw, featuredKeys);
  const excludedItems = rankItems(
    resolved.filter(({ r }) => r.included === false).map(({ day }) => day),
  );
  const blurbs: Record<string, string> = {};
  for (const { r, day } of resolved) {
    const blurb = (r.short_description as string | null) ?? null;
    if (blurb?.trim()) blurbs[day.key] = blurb.trim();
  }

  return {
    resolved,
    featuredKeys,
    includedItems,
    excludedItems,
    allItems: [...includedItems, ...excludedItems],
    blurbs,
  };
}

/**
 * Featured slides from the latest render, in carousel order.
 * Text comes from the current draft rows (overrides included). Slides whose
 * item was removed from the draft are skipped.
 */
function itemsFromLatestRender(
  slideSpecs: unknown,
  resolved: ResolvedItem[],
): DayItem[] | null {
  if (!Array.isArray(slideSpecs) || slideSpecs.length === 0) return null;
  const byId = new Map<string, { row: Record<string, unknown>; day: DayItem }>();
  for (const entry of resolved) {
    const id = String(entry.r.id ?? "");
    if (id) byId.set(id, { row: entry.r, day: entry.day });
  }
  const out: DayItem[] = [];
  for (const spec of slideSpecs) {
    if (!spec || typeof spec !== "object") continue;
    const slide = spec as {
      kind?: string;
      itemId?: string;
      item?: {
        title?: string;
        time?: string;
        brewery?: string;
        description?: string | null;
        blurb?: string | null;
        meta?: string | null;
        sort_time?: string | null;
        sort_date?: string | null;
      };
    };
    if (slide.kind !== "featured") continue;
    const itemId = String(slide.itemId ?? "");
    const live = itemId ? byId.get(itemId) : undefined;
    if (live && live.row.included === false) continue;
    const baked = slide.item;
    if (live) {
      out.push(live.day);
      continue;
    }
    if (!baked?.title) continue;
    out.push({
      key: `slide:${itemId || out.length}`,
      type: "event",
      id: itemId || String(out.length),
      brewery_id: null,
      brewery: baked.brewery || "",
      brewery_handle: null,
      title: baked.title,
      sort_time: baked.sort_time ?? null,
      sort_date: baked.sort_date ?? null,
      time_label: baked.time || "",
      meta: baked.meta ?? null,
      description: baked.description ?? baked.blurb ?? null,
      cost: 0,
      recurring: false,
      featured_by_brewery: false,
    });
  }
  return out.length ? out : null;
}

async function writeInstagramCaption(opts: {
  post: Record<string, unknown>;
  includedItems: DayItem[];
  allItems: DayItem[];
  featuredKeys: string[];
  blurbs: Record<string, string>;
  /** Slides from the latest render, in carousel order. */
  renderedItems?: DayItem[] | null;
}): Promise<{ caption: string; usedLlm: boolean; warning: string | null }> {
  const db = adminClient();
  const date = String(opts.post.post_date);
  const city = (opts.post.city as string | null) ?? "Colorado Springs";
  const period = resolveDraftPeriod(opts.post.format, date);
  const periodCtx = { long: period.long, when: period.when };

  const { data: brand } = opts.post.brand_profile_id
    ? await db.from("brand_profiles").select("id, promo_slides, promo_slide_urls").eq("id", opts.post.brand_profile_id).maybeSingle()
    : await db.from("brand_profiles").select("id, promo_slides, promo_slide_urls").eq("is_default", true).limit(1).maybeSingle();

  const slideItems = opts.renderedItems?.length
    ? opts.renderedItems
    : pickSlideItems(
      opts.includedItems.map((i) => ({ ...i, id: i.key })),
      opts.featuredKeys,
      promoSlides(brand).length,
    );
  const lead = slideItems.slice(0, CAPTION_ITEMS);
  const rest = slideItems.slice(CAPTION_ITEMS);

  let warning: string | null = null;
  let caption: string;
  let usedLlm = false;
  try {
    caption = await captionWithLlm(lead, opts.includedItems, date, city, periodCtx, rest);
    usedLlm = true;
  } catch (e) {
    warning = `LLM caption failed, used template caption: ${(e as Error).message}`;
    caption = captionDeterministic(lead, date, city, opts.blurbs, periodCtx);
  }
  caption = finalizeTags(caption, opts.allItems, slideItems);
  return { caption, usedLlm, warning };
}

/** Post-render: regenerate Instagram caption from current featured/included marks. */
async function buildCaptionOnly(postId: string) {
  const db = adminClient();
  const { data: post, error } = await db.from("social_posts").select("*").eq("id", postId).single();
  if (error || !post) throw new HttpError(404, "Post not found");
  if (["publishing", "published"].includes(post.status)) {
    throw new HttpError(409, `Can't rebuild caption for a post that is ${post.status}`);
  }

  const date = String(post.post_date);
  const period = resolveDraftPeriod(post.format, date);
  const loaded = await loadResolvedItems(postId, date, period.dates);
  const { caption, usedLlm, warning } = await writeInstagramCaption({
    post,
    includedItems: loaded.includedItems,
    allItems: loaded.allItems,
    featuredKeys: loaded.featuredKeys,
    blurbs: loaded.blurbs,
    renderedItems: itemsFromLatestRender(post.slide_specs, loaded.resolved),
  });

  const { error: postErr } = await db
    .from("social_posts")
    .update({
      caption,
      used_llm: usedLlm || Boolean(post.used_llm),
      error: warning,
    })
    .eq("id", postId);
  if (postErr) throw new HttpError(500, `Update caption failed: ${postErr.message}`);

  return json({
    post_id: postId,
    caption_only: true,
    caption,
    included: loaded.includedItems.length,
    used_llm: usedLlm || Boolean(post.used_llm),
    warning,
  });
}

async function rebuildFromAdminMarks(postId: string) {
  const db = adminClient();
  const { data: post, error } = await db.from("social_posts").select("*").eq("id", postId).single();
  if (error || !post) throw new HttpError(404, "Post not found");
  if (["publishing", "published"].includes(post.status)) {
    throw new HttpError(409, `Can't rebuild a post that is ${post.status}`);
  }

  const date = String(post.post_date);
  const period = resolveDraftPeriod(post.format, date);
  const loaded = await loadResolvedItems(postId, date, period.dates);

  const orderedKeys = loaded.allItems.map((i) => i.key);
  const keyToRow = new Map(loaded.resolved.map(({ r, day }) => [day.key, r]));

  // Re-order rows: included (ranked) first, then excluded — keep admin included/featured flags.
  // Instagram caption is left alone (Build Caption is the separate post-render step).
  for (let position = 0; position < orderedKeys.length; position++) {
    const row = keyToRow.get(orderedKeys[position]);
    if (!row?.id) continue;
    const { error: updErr } = await db
      .from("social_post_items")
      .update({ position })
      .eq("id", row.id);
    if (updErr) throw new HttpError(500, `Update item order failed: ${updErr.message}`);
  }

  const { error: postErr } = await db
    .from("social_posts")
    .update({
      cover_line: coverLine(loaded.includedItems),
      status: "draft",
      error: null,
      image_urls: [],
      slide_count: 0,
      slide_specs: null,
    })
    .eq("id", postId);
  if (postErr) throw new HttpError(500, `Update post failed: ${postErr.message}`);

  const count = (t: string) => loaded.allItems.filter((i) => i.type === t).length;
  return json({
    post_id: postId,
    rebuilt: true,
    date,
    dates: period.dates,
    format: period.format,
    city: (post.city as string | null) ?? "Colorado Springs",
    found: { events: count("event"), releases: count("release"), deals: count("deal") },
    included: loaded.includedItems.length,
    used_llm: Boolean(post.used_llm),
  });
}
