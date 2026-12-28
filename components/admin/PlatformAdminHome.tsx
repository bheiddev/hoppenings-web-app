import { AdminHomeTopTabs, type AdminHomeTab } from '@/components/admin/AdminHomeTopTabs'
import { BreweryStaffSection } from '@/components/admin/BreweryStaffSection'
import { ProfileBackgroundsSection } from '@/components/admin/ProfileBackgroundsSection'
import { BreweryVisitsSection } from '@/components/admin/BreweryVisitsSection'
import { CouponsTapTrackersSection } from '@/components/admin/CouponsTapTrackersSection'
import { ProfilesSection } from '@/components/admin/ProfilesSection'
import { MobileAnalyticsSection } from '@/components/admin/MobileAnalyticsSection'
import { PushNotificationsSection } from '@/components/admin/PushNotificationsSection'
import { RegionAdminPanel } from '@/components/admin/RegionAdminPanel'
import { SeoAnalyticsSection } from '@/components/admin/SeoAnalyticsSection'
import { PaidAdSection } from '@/components/admin/PaidAdSection'
import { SocialSection } from '@/components/admin/SocialSection'
import {
  buildRegionBuckets,
  getBreweriesWithEvents,
  groupByRegion,
  UNASSIGNED_REGION_KEY,
  type BreweryWithData,
  type RegionBucket,
} from '@/lib/breweriesEventsRegions'
import { REGION_LINK_ORDER } from '@/lib/seoCities'
import { getBreweryVisitsOverview } from '@/lib/adminBreweryVisits'
import { getCouponsTapTrackersOverview } from '@/lib/adminCouponsTapTrackers'
import { getProfilesOverview } from '@/lib/adminProfiles'
import { getBreweryAdminProfiles } from '@/lib/breweryStaffProfiles'
import { getMobileAnalyticsSummary } from '@/lib/ga4'
import { getSeoAnalyticsSummary } from '@/lib/gsc'
import { generateBrewerySlug } from '@/lib/slug'
import type { SeoBreweryRef } from '@/lib/seoBreweryQueryMatches'

const REGION_TAB_ORDER: { slug: string; label: string; group: string; groupOrder: number }[] = [
  // Colorado (0)
  { slug: 'colorado-springs', label: 'Colorado Springs Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'boulder', label: 'Boulder Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'fort-collins', label: 'Fort Collins Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'loveland', label: 'Loveland Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'greeley', label: 'Greeley Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'longmont', label: 'Longmont Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'golden', label: 'Golden Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'pueblo', label: 'Pueblo Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'summit-county', label: 'Summit County Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'vail', label: 'Vail Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'aspen', label: 'Aspen Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'steamboat-springs', label: 'Steamboat Springs Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'salida-poncha-springs', label: 'Salida Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'grand-junction', label: 'Grand Junction Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'palisade', label: 'Palisade Content', group: 'Colorado', groupOrder: 0 },
  { slug: 'durango', label: 'Durango Content', group: 'Colorado', groupOrder: 0 },
  // Pacific Northwest (1)
  { slug: 'portland-or', label: 'Portland, OR Content', group: 'Pacific Northwest', groupOrder: 1 },
  { slug: 'seattle', label: 'Seattle Content', group: 'Pacific Northwest', groupOrder: 1 },
  { slug: 'bend-or', label: 'Bend, OR Content', group: 'Pacific Northwest', groupOrder: 1 },
  // California (2)
  { slug: 'san-diego', label: 'San Diego Content', group: 'California', groupOrder: 2 },
  // Mountain West (3)
  { slug: 'salt-lake-city', label: 'Salt Lake City Content', group: 'Mountain West', groupOrder: 3 },
  { slug: 'boise', label: 'Boise Content', group: 'Mountain West', groupOrder: 3 },
  { slug: 'albuquerque', label: 'Albuquerque Content', group: 'Mountain West', groupOrder: 3 },
  { slug: 'phoenix', label: 'Phoenix Content', group: 'Mountain West', groupOrder: 3 },
  { slug: 'tucson', label: 'Tucson Content', group: 'Mountain West', groupOrder: 3 },
  // Southeast (4)
  { slug: 'asheville', label: 'Asheville Content', group: 'Southeast', groupOrder: 4 },
  { slug: 'richmond', label: 'Richmond Content', group: 'Southeast', groupOrder: 4 },
  { slug: 'charlotte', label: 'Charlotte Content', group: 'Southeast', groupOrder: 4 },
  { slug: 'raleigh', label: 'Raleigh Content', group: 'Southeast', groupOrder: 4 },
  { slug: 'nashville', label: 'Nashville Content', group: 'Southeast', groupOrder: 4 },
  { slug: 'tampa', label: 'Tampa Content', group: 'Southeast', groupOrder: 4 },
  // Mid-Atlantic & Northeast (5)
  { slug: 'philadelphia', label: 'Philadelphia Content', group: 'Mid-Atlantic & Northeast', groupOrder: 5 },
  { slug: 'baltimore-md', label: 'Baltimore, MD Content', group: 'Mid-Atlantic & Northeast', groupOrder: 5 },
  { slug: 'boston', label: 'Boston Content', group: 'Mid-Atlantic & Northeast', groupOrder: 5 },
  { slug: 'burlington-vt', label: 'Burlington, VT Content', group: 'Mid-Atlantic & Northeast', groupOrder: 5 },
  { slug: 'mystic-ct', label: 'Mystic, CT Content', group: 'Mid-Atlantic & Northeast', groupOrder: 5 },
  // Midwest (6)
  { slug: 'chicago', label: 'Chicago Content', group: 'Midwest', groupOrder: 6 },
  { slug: 'minneapolis', label: 'Minneapolis Content', group: 'Midwest', groupOrder: 6 },
  { slug: 'milwaukee', label: 'Milwaukee Content', group: 'Midwest', groupOrder: 6 },
  { slug: 'cleveland', label: 'Cleveland Content', group: 'Midwest', groupOrder: 6 },
  { slug: 'columbus', label: 'Columbus Content', group: 'Midwest', groupOrder: 6 },
  { slug: 'madison', label: 'Madison Content', group: 'Midwest', groupOrder: 6 },
  { slug: 'grand-rapids', label: 'Grand Rapids Content', group: 'Midwest', groupOrder: 6 },
  { slug: 'kalamazoo', label: 'Kalamazoo Content', group: 'Midwest', groupOrder: 6 },
  { slug: 'cincinnati', label: 'Cincinnati Content', group: 'Midwest', groupOrder: 6 },
  // South & Central (7)
  { slug: 'austin', label: 'Austin Content', group: 'South & Central', groupOrder: 7 },
  { slug: 'pittsburgh', label: 'Pittsburgh Content', group: 'South & Central', groupOrder: 7 },
  { slug: 'lehigh-valley', label: 'Lehigh Valley Content', group: 'South & Central', groupOrder: 7 },
  { slug: 'kansas-city', label: 'Kansas City Content', group: 'South & Central', groupOrder: 7 },
]

function regionTab(
  bucket: RegionBucket | undefined,
  byRegion: Map<string, BreweryWithData[]>,
  slug: string,
  tabLabel: string,
  group?: string,
  groupOrder?: number,
): AdminHomeTab {
  const regionBreweries = bucket ? (byRegion.get(bucket.normKey) ?? []) : []
  const regionLabel = bucket?.displayLabel ?? tabLabel.replace(/ Content$/, '')
  return {
    id: `region:${slug}`,
    label: tabLabel,
    count: regionBreweries.length,
    group,
    groupOrder,
    panel: (
      <RegionAdminPanel
        regionBreweries={regionBreweries}
        regionLabel={regionLabel}
        sectionHeading={bucket?.sectionHeading ?? `${regionLabel} Breweries`}
      />
    ),
  }
}

/** Full platform content-admin home (server-rendered data). */
export async function PlatformAdminHome() {
  const [
    breweriesWithData,
    analytics,
    seo,
    staffProfiles,
    couponsTapTrackers,
    breweryVisits,
    profilesOverview,
  ] = await Promise.all([
    getBreweriesWithEvents(),
    getMobileAnalyticsSummary(),
    getSeoAnalyticsSummary(),
    getBreweryAdminProfiles(),
    getCouponsTapTrackersOverview(),
    getBreweryVisitsOverview(),
    getProfilesOverview(),
  ])
  const byRegion = groupByRegion(breweriesWithData)
  const regionBuckets = buildRegionBuckets(breweriesWithData)
  const bucketBySlug = new Map(regionBuckets.map((b) => [b.slug, b]))
  const socialCities = [...regionBuckets]
    .filter((b) => b.normKey !== UNASSIGNED_REGION_KEY)
    .sort((a, b) => {
      const ai = REGION_LINK_ORDER.indexOf(a.slug)
      const bi = REGION_LINK_ORDER.indexOf(b.slug)
      if (ai === -1 && bi === -1) {
        return a.displayLabel.localeCompare(b.displayLabel, undefined, { sensitivity: 'base' })
      }
      if (ai === -1) return 1
      if (bi === -1) return -1
      return ai - bi
    })
    .map((b) => b.displayLabel)
  const seoBreweries: SeoBreweryRef[] = breweriesWithData.map(({ brewery }) => ({
    id: brewery.id,
    name: brewery.name,
    region: brewery.Region,
    latitude: brewery.latitude,
    longitude: brewery.longitude,
    slug: generateBrewerySlug(brewery.name, brewery.location, brewery.id),
  }))

  const tabs: AdminHomeTab[] = [
    {
      id: 'mobile',
      label: 'Mobile App Analytics',
      panel: <MobileAnalyticsSection result={analytics} />,
    },
    {
      id: 'seo',
      label: 'Website Analytics',
      panel: <SeoAnalyticsSection result={seo} breweries={seoBreweries} />,
    },
    {
      id: 'brewery-visits',
      label: 'Brewery Visits',
      panel: <BreweryVisitsSection result={breweryVisits} />,
    },
    {
      id: 'coupons-tap-trackers',
      label: 'Tap Tracker',
      panel: <CouponsTapTrackersSection result={couponsTapTrackers} visits={breweryVisits} />,
    },
    {
      id: 'profiles',
      label: 'Profiles',
      panel: <ProfilesSection result={profilesOverview} />,
    },
    {
      id: 'push-notifications',
      label: 'Push Notifications',
      panel: <PushNotificationsSection />,
    },
    {
      id: 'social',
      label: 'Social',
      panel: <SocialSection cities={socialCities} />,
    },
    {
      id: 'paid-ad',
      label: 'Paid Ad',
      panel: <PaidAdSection cities={socialCities} />,
    },
    {
      id: 'brewery-staff',
      label: 'Brewery Staff',
      panel: <BreweryStaffSection rows={staffProfiles.rows} error={staffProfiles.error} />,
    },
    {
      id: 'profile-backgrounds',
      label: 'Profile Backgrounds',
      panel: <ProfileBackgroundsSection />,
    },
    ...REGION_TAB_ORDER.map(({ slug, label, group, groupOrder }) =>
      regionTab(bucketBySlug.get(slug), byRegion, slug, label, group, groupOrder)
    ),
  ]

  for (const bucket of regionBuckets) {
    if (REGION_TAB_ORDER.some((r) => r.slug === bucket.slug)) continue
    tabs.push(
      regionTab(bucket, byRegion, bucket.slug, `${bucket.displayLabel} Content`),
    )
  }

  return <AdminHomeTopTabs tabs={tabs} defaultTabId="mobile" />
}
