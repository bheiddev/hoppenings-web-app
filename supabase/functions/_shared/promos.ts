// Promo slides for the carousel / reel.
// Social posts use the static ad files from Supabase storage (brand_profiles.promo_slides /
// promo_slide_urls). Paid Ad tab can still render animated templates separately.

export type PromoVariant = "tap_tracker" | "app";

export type Promo =
  | { kind: "template"; variant: PromoVariant; position: number | "last" }
  | { kind: "static"; url: string; position: number | "last" };

/** Map a known campaign PNG URL to a variant label (for pinning / demotion). */
export function variantFromUrl(url: string): PromoVariant | null {
  const u = url.split("?")[0].toLowerCase();
  if (/tap[-_]?tracker|unnamed\.png|come-back|earn-free-beer/i.test(u)) return "tap_tracker";
  if (/promo[-_]?app|app-v\d|get-the-app|brewery-scene|in-your-pocket/i.test(u)) return "app";
  return null;
}

function isSameStatic(a: Promo, b: Promo): boolean {
  if (a.kind !== "static" || b.kind !== "static") return false;
  return a.url.split("?")[0] === b.url.split("?")[0];
}

/**
 * Static promo slides from brand storage URLs.
 * Tap-tracker–like URLs pin at position 6; app-like URLs go last. No animated templates.
 */
// deno-lint-ignore no-explicit-any
export function promoSlides(brand: Record<string, any> | null | undefined): Promo[] {
  const fromBrand: Promo[] = [
    ...(Array.isArray(brand?.promo_slides) ? brand!.promo_slides : [])
      // deno-lint-ignore no-explicit-any
      .filter((p: any) => p && typeof p.url === "string" && p.url.trim())
      // deno-lint-ignore no-explicit-any
      .map((p: any): Promo => {
        const url = p.url.trim();
        const position: number | "last" =
          Number.isInteger(Number(p.position)) && Number(p.position) >= 1
            ? Number(p.position)
            : "last";
        return { kind: "static", url, position };
      }),
    ...(Array.isArray(brand?.promo_slide_urls) ? brand!.promo_slide_urls : [])
      .filter((u: unknown) => typeof u === "string" && (u as string).trim())
      .map((u: string): Promo => ({
        kind: "static",
        url: (u as string).trim(),
        position: "last",
      })),
  ];

  // Dedupe by URL path.
  const seen = new Set<string>();
  const unique = fromBrand.filter((p) => {
    if (p.kind !== "static") return false;
    const key = p.url.split("?")[0];
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const tap = unique.find(
    (p): p is Extract<Promo, { kind: "static" }> =>
      p.kind === "static" && variantFromUrl(p.url) === "tap_tracker",
  );
  const app = unique.find(
    (p): p is Extract<Promo, { kind: "static" }> =>
      p.kind === "static" && variantFromUrl(p.url) === "app",
  );
  const other = unique.filter((p) => {
    if (tap && isSameStatic(p, tap)) return false;
    if (app && isSameStatic(p, app)) return false;
    return true;
  });

  const list: Promo[] = [];
  if (tap) list.push({ kind: "static", url: tap.url, position: 6 });
  for (const p of other) list.push(p);
  if (app) list.push({ kind: "static", url: app.url, position: "last" });

  return list.slice(0, 3);
}

/** Resolve a storage URL for a promo variant from the brand row (if configured). */
// deno-lint-ignore no-explicit-any
export function staticPromoUrlForVariant(
  brand: Record<string, any> | null | undefined,
  variant: PromoVariant,
): string | null {
  for (const p of promoSlides(brand)) {
    if (p.kind === "static" && variantFromUrl(p.url) === variant) return p.url;
  }
  return null;
}
