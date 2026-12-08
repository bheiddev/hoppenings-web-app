import { getSeoAnalyticsSummary, type SeoAnalyticsResult, type SeoRow } from '@/lib/gsc'
import {
  matchSeoQueriesToBreweries,
  scoreQueryAgainstBrewery,
  type SeoBreweryRef,
} from '@/lib/seoBreweryQueryMatches'

export type StaffSeoAnalyticsSummary = {
  rangeLabel: string
  siteUrl: string
  breweryName: string
  slug: string
  clicks: number
  impressions: number
  queries: SeoRow[]
  pages: SeoRow[]
  note: string
}

export type StaffSeoAnalyticsResult =
  | { ok: true; data: StaffSeoAnalyticsSummary }
  | { ok: false; error: string }

/** Soft-filter site GSC data to one brewery (query name match + brewery page path). */
export async function getStaffSeoAnalyticsSummary(
  brewery: SeoBreweryRef,
): Promise<StaffSeoAnalyticsResult> {
  const full = await getSeoAnalyticsSummary()
  if (!full.ok) return full

  const pathNeedle = `/breweries/${brewery.slug}`
  const pages = full.data.pages.filter((p) => {
    const label = p.label.toLowerCase()
    return label.includes(pathNeedle.toLowerCase()) || label.includes(brewery.slug.toLowerCase())
  })

  const matched = matchSeoQueriesToBreweries(full.data.queries, [brewery])
  const breweryMatch = matched.find((m) => m.breweryId === brewery.id)
  const queries: SeoRow[] = (breweryMatch?.queries ?? [])
    .map((q) => ({
      label: q.query,
      clicks: q.clicks,
      impressions: q.impressions,
      ctr: q.impressions > 0 ? q.clicks / q.impressions : 0,
      position: 0,
    }))
    .slice(0, 40)

  // Also keep high-scoring raw queries not already listed.
  if (queries.length < 15) {
    const seen = new Set(queries.map((q) => q.label.toLowerCase()))
    for (const row of full.data.queries) {
      if (queries.length >= 40) break
      if (seen.has(row.label.toLowerCase())) continue
      if (scoreQueryAgainstBrewery(row.label, brewery.name) <= 0) continue
      queries.push(row)
      seen.add(row.label.toLowerCase())
    }
  }

  const clicks =
    (breweryMatch?.clicks ?? 0) + pages.reduce((sum, p) => sum + p.clicks, 0)
  const impressions =
    (breweryMatch?.impressions ?? 0) + pages.reduce((sum, p) => sum + p.impressions, 0)

  return {
    ok: true,
    data: {
      rangeLabel: full.data.rangeLabel,
      siteUrl: full.data.siteUrl,
      breweryName: brewery.name,
      slug: brewery.slug,
      clicks,
      impressions,
      queries,
      pages,
      note:
        'Website metrics are approximate: Search Console queries matched to your brewery name, plus views of your brewery page.',
    },
  }
}

export function toSeoResultShape(staff: StaffSeoAnalyticsResult): SeoAnalyticsResult {
  if (!staff.ok) return staff
  return {
    ok: true,
    data: {
      rangeLabel: staff.data.rangeLabel,
      siteUrl: staff.data.siteUrl,
      clicks: staff.data.clicks,
      impressions: staff.data.impressions,
      ctr:
        staff.data.impressions > 0 ? staff.data.clicks / staff.data.impressions : 0,
      position: 0,
      queries: staff.data.queries,
      pages: staff.data.pages,
      dates: [],
    },
  }
}
