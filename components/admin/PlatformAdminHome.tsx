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

const REGION_TAB_ORDER: { slug: string; label: string }[] = [
  // Colorado
  { slug: 'colorado-springs', label: 'Colorado Springs Content' },
  { slug: 'boulder', label: 'Boulder Content' },
  { slug: 'fort-collins', label: 'Fort Collins Content' },
  { slug: 'loveland', label: 'Loveland Content' },
  { slug: 'greeley', label: 'Greeley Content' },
  { slug: 'longmont', label: 'Longmont Content' },
  { slug: 'golden', label: 'Golden Content' },
  { slug: 'pueblo', label: 'Pueblo Content' },
  { slug: 'summit-county', label: 'Summit County Content' },
  { slug: 'vail', label: 'Vail Content' },
  { slug: 'aspen', label: 'Aspen Content' },
  { slug: 'steamboat-springs', label: 'Steamboat Springs Content' },
  { slug: 'salida-poncha-springs', label: 'Salida Content' },
  { slug: 'grand-junction', label: 'Grand Junction Content' },
  { slug: 'palisade', label: 'Palisade Content' },
  { slug: 'durango', label: 'Durango Content' },
  // Pacific Northwest
  { slug: 'portland-or', label: 'Portland, OR Content' },
  { slug: 'seattle', label: 'Seattle Content' },
  { slug: 'bend-or', label: 'Bend, OR Content' },
  // California
  { slug: 'san-diego', label: 'San Diego Content' },
  // Mountain West
  { slug: 'salt-lake-city', label: 'Salt Lake City Content' },
  { slug: 'boise', label: 'Boise Content' },
  { slug: 'albuquerque', label: 'Albuquerque Content' },
  { slug: 'phoenix', label: 'Phoenix Content' },
  { slug: 'tucson', label: 'Tucson Content' },
  // Southeast
  { slug: 'asheville', label: 'Asheville Content' },
  { slug: 'richmond', label: 'Richmond Content' },
  { slug: 'charlotte', label: 'Charlotte Content' },
  { slug: 'raleigh', label: 'Raleigh Content' },
  { slug: 'nashville', label: 'Nashville Content' },
  { slug: 'tampa', label: 'Tampa Content' },
  // Mid-Atlantic & Northeast
  { slug: 'philadelphia', label: 'Philadelphia Content' },
  { slug: 'baltimore-md', label: 'Baltimore, MD Content' },
  { slug: 'boston', label: 'Boston Content' },
  { slug: 'burlington-vt', label: 'Burlington, VT Content' },
  { slug: 'mystic-ct', label: 'Mystic, CT Content' },
  // Midwest
  { slug: 'chicago', label: 'Chicago Content' },
  { slug: 'minneapolis', label: 'Minneapolis Content' },
  { slug: 'milwaukee', label: 'Milwaukee Content' },
  { slug: 'cleveland', label: 'Cleveland Content' },
  { slug: 'columbus', label: 'Columbus Content' },
  { slug: 'madison', label: 'Madison Content' },
  { slug: 'grand-rapids', label: 'Grand Rapids Content' },
  { slug: 'kalamazoo', label: 'Kalamazoo Content' },
  { slug: 'cincinnati', label: 'Cincinnati Content' },
  // South & Central
  { slug: 'austin', label: 'Austin Content' },
  { slug: 'pittsburgh', label: 'Pittsburgh Content' },
  { slug: 'lehigh-valley', label: 'Lehigh Valley Content' },
  { slug: 'kansas-city', label: 'Kansas City Content' },
]

function regionTab(
  bucket: RegionBucket | undefined,
  byRegion: Map<string, BreweryWithData[]>,
  slug: string,
  tabLabel: string,
): AdminHomeTab {
  const regionBreweries = bucket ? (byRegion.get(bucket.normKey) ?? []) : []
  const regionLabel = bucket?.displayLabel ?? tabLabel.replace(/ Content$/, '')
  return {
    id: `region:${slug}`,
    label: tabLabel,
    count: regionBreweries.length,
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
    ...REGION_TAB_ORDER.map(({ slug, label }) =>
      regionTab(bucketBySlug.get(slug), byRegion, slug, label)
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
