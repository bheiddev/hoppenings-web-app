# Hoppenings Web App — Claude Rules

## Stack
- **Next.js App Router** (TypeScript, Tailwind CSS)
- **Supabase** (Postgres + Storage + Auth)
- **OpenAI** for image gen/edit; **Anthropic Claude** for text enrichment
- **sharp** for image processing

---

## Navigation & Headers — The #1 Source of Churn

### Rule: One header per page, always
The global `<Navigation />` in `app/layout.tsx` is the **only** header for every page except those listed below. Never add a second header to a component or page.

### Pages where Navigation returns `null` (owns its own viewport):
- `/` — homepage (SVG map, region picker)
- `/collab-fest-ad`
- `/checkin` and `/checkin/*`
- `/perks` and `/perks/*`
- `/breweries/[slug]` — individual brewery landing pages

### Pages where Navigation DOES render (don't suppress it):
- `/[city]` — city landing pages (e.g. `/colorado-springs`)
- `/[city]/*` — all city subpages
- `/events`, `/releases`, `/breweries`, `/profile`, `/connect-instagram`
- `/admin` and all admin pages

### `RegionExploreLanding` accounts for the nav
The main content grid uses `min-h-[calc(100dvh-4rem)]` — that `4rem` is the 64px nav height. Don't change this.

### If a duplicate header appears:
1. Check `Navigation.tsx` suppression list — is the route accidentally excluded?
2. Check if the page component or a child renders its own `<header>` or `<nav>` with a logo. Remove the embedded one; the global nav is the source of truth.
3. `PoshLanding.tsx` renders its own `<header>` with `AuthNavActions` — do NOT use `PoshLanding` on routes where Navigation is active.

---

## Admin Performance — The #2 Source of Churn

### Why the admin is slow
`router.refresh()` triggers a full re-render of `PlatformAdminHome`, which runs 7 queries including `getBreweriesWithEvents()` across all breweries platform-wide. It gets slower as the platform grows.

### When to call `router.refresh()` — and when NOT to
| Action | Call `router.refresh()`? | Reason |
|--------|--------------------------|--------|
| Delete event / release / food truck / deal | **NO** | Server state is already correct; optimistic removal is the full story |
| Reject proposed event / beer release | **NO** | Same — item is gone, nothing new to fetch |
| Accept proposed event / beer release | **YES** | The accepted item must appear in the canonical table column |
| Create event / release / food truck / deal | **YES** | Need server-generated ID and row data |
| Edit / update an item | **YES** | Need server-confirmed updated values |

### Optimistic UI pattern for admin table mutations
Every admin table component (EventsTableWithDelete, BeerReleasesTableWithActions, etc.) follows this pattern:

```tsx
const [localItems, setLocalItems] = useState(items) // initialized from prop

async function handleDelete(id: string) {
  setLocalItems(prev => prev.filter(i => i.id !== id)) // optimistic removal
  const result = await deleteAction(id)
  if (!result?.ok) {
    setLocalItems(items) // restore on failure
    setActionError(result?.error ?? 'Failed to delete')
  }
  // NO router.refresh() here
}
```

---

## Images — Always WebP

- **Never upload PNG** to Supabase storage. Always convert with `sharp` before uploading.
- Conversion: `await sharp(buffer).webp({ quality: 90 }).toBuffer()`
- Change storage path extension from `.png` → `.webp` and contentType to `image/webp`
- This applies to: brewery images (refresh from Google route, batch agent), profile backgrounds, any other image pipeline

### Supabase storage URL formats
```
Signed:  .../storage/v1/object/sign/{bucket}/{path}?token=...
Public:  .../storage/v1/object/public/{bucket}/{path}
```
Extract the path with the regex in `app/api/bulk-convert-brewery-images/route.ts`.

---

## AI Models

| Use case | Model |
|----------|-------|
| Brewery image generation / editing | `gpt-image-2.6-flare` via `openai.images.edit()` |
| Profile background generation | `gpt-image-2.6-flare` via `openai.images.generate()` |
| Event/content enrichment | Claude Haiku (via Anthropic SDK) |

**Never use `gpt-image-1`** — it doesn't exist and will throw a 400 error.

---

## Crawler / Pipeline Architecture

### Where configs live
- Crawler configs are stored in `brewery_crawler_configs` table with `config_type` = `'events'` or `'releases'`
- `enabled = true` means the crawler is active; to remove a crawler, delete the row via `DELETE /api/brewery-crawler-configs?breweryId=X&configType=events`
- The UI control is `EventSyncControl` which has a "Remove crawler" button

### Business rules applied after enrichment
In `applyBusinessRules()` (in `app/api/brewery-events-sync/sources/_enrich.ts`):
- If description contains **charity** keyword AND **$X off** pattern → set `cost = 0`
- URLs in descriptions get paragraph breaks wrapping them (`\n\n{url}\n\n`)
- Applied in both the sync route (`/api/brewery-events-sync`) and pipeline route (`/api/pipeline/events-enrich`)

### Adding a new crawler
1. Add a row to `brewery_crawler_configs` or use `BreweryPipelineControl` in the admin UI
2. The `SourceConfig` type (in `lib/crawlerTypes.ts`) defines the shape
3. Goat Patch Brewing is a special case — all locations share one Squarespace collection; see `goatPatchConfig()` in `BreweriesEventsRegionContent.tsx`

---

## Admin Region Tabs

### Sort order
Regions in the admin dropdown sort by **state group first** (groupOrder), then **brewery count descending** within each state.

Group assignments are in `PlatformAdminHome.tsx` → `REGION_TAB_ORDER`. When adding a new region:
1. Add an entry in `REGION_TAB_ORDER` with the correct `group` and `groupOrder`
2. No code changes needed in `BreweriesEventsRegionContent` — regions load dynamically

### Current groups (groupOrder)
| groupOrder | Group |
|-----------|-------|
| 0 | Colorado |
| 1 | Pacific Northwest |
| 2 | California |
| 3 | Mountain West |
| 4 | Southeast |
| 5 | Mid-Atlantic & Northeast |
| 6 | Midwest |
| 7 | South & Central |

---

## Styling Conventions

- **Colors**: always from `@/lib/colors` (`Colors.*`) — no hardcoded hex values
- **Fonts**: `var(--font-fjalla-one)` for headings/labels, `var(--font-be-vietnam-pro)` for body text
- **Dark backgrounds**: `Colors.primaryDark` (`#3A1515`)
- **Accent**: `Colors.accent` (gold/amber)
- City/region page backgrounds match the sticky nav background — they intentionally blend

---

## Common Gotchas

- `AuthNavActions` returns `null` while `isLoading` — the nav renders without buttons momentarily; this is expected and not a bug
- `revalidatePath()` in server actions marks ISR cache stale but doesn't block the UI — it's fire-and-forget
- `getBreweriesWithEvents()` is the heaviest query in the system — avoid calling it more than once per page load
- City page content uses `min-h-[calc(100dvh-4rem)]` to leave room for the 64px sticky nav — don't remove this
- `PoshLanding` has its own embedded `<header>` with `AuthNavActions` — only use it on routes where Navigation is suppressed (homepage, brewery pages)
