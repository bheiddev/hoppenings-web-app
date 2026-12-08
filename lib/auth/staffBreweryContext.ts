import { getSupabaseBrowser } from '@/lib/supabaseBrowser'
import { getProfileFromAccessToken } from '@/lib/auth/breweryEditorAccess'
import { getServerActionClient } from '@/lib/supabaseServer'

export type StaffBreweryOption = {
  id: string
  name: string
  slugHint: string | null
  location: string | null
  /** breweries."Region" — used as social draft city scope. */
  region: string | null
}

export type StaffBreweryContext = {
  userId: string
  isContentAdmin: boolean
  isBreweryStaff: boolean
  breweries: StaffBreweryOption[]
  activeBreweryId: string | null
}

function mapBreweryRows(
  rows: {
    id: string
    name: string | null
    location: string | null
    region?: string | null
  }[],
): StaffBreweryOption[] {
  return rows
    .map((b) => ({
      id: b.id,
      name: (b.name || 'Unknown brewery').trim() || 'Unknown brewery',
      slugHint: null,
      location: b.location,
      region: b.region?.trim() || null,
    }))
    .sort((a, b) => {
      const byName = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      if (byName !== 0) return byName
      return (a.location || '').localeCompare(b.location || '', undefined, { sensitivity: 'base' })
    })
}

/** Browser: load brewery assignments for the signed-in staff user. */
export async function loadStaffBreweryContextClient(userId: string): Promise<StaffBreweryContext> {
  const supabase = getSupabaseBrowser()
  const { data: profile } = await supabase
    .from('profiles')
    .select('admin, brewery_admin, staff_brewery_id')
    .eq('id', userId)
    .maybeSingle()

  const isContentAdmin = Boolean(profile?.admin)
  const isBreweryStaff = Boolean(profile?.brewery_admin)
  const activeBreweryId = (profile?.staff_brewery_id as string | null) ?? null

  if (isContentAdmin || !isBreweryStaff) {
    return {
      userId,
      isContentAdmin,
      isBreweryStaff: false,
      breweries: [],
      activeBreweryId: null,
    }
  }

  const breweryIds = new Set<string>()
  if (activeBreweryId) breweryIds.add(activeBreweryId)

  const { data: memberships, error: membershipError } = await supabase
    .from('profile_staff_breweries')
    .select('brewery_id')
    .eq('user_id', userId)

  if (membershipError) {
    console.warn('profile_staff_breweries read failed:', membershipError.message)
  } else {
    for (const row of memberships ?? []) {
      if (row.brewery_id) breweryIds.add(row.brewery_id as string)
    }
  }

  if (breweryIds.size === 0) {
    return {
      userId,
      isContentAdmin,
      isBreweryStaff: true,
      breweries: [],
      activeBreweryId: null,
    }
  }

  const { data: breweries, error: breweryError } = await supabase
    .from('breweries')
    .select('id, name, location, Region')
    .in('id', [...breweryIds])

  if (breweryError) {
    console.error('Error loading staff breweries:', breweryError)
    return {
      userId,
      isContentAdmin,
      isBreweryStaff: true,
      breweries: [],
      activeBreweryId,
    }
  }

  return {
    userId,
    isContentAdmin,
    isBreweryStaff: true,
    breweries: mapBreweryRows(
      (breweries ?? []).map((b) => ({
        id: b.id as string,
        name: (b.name as string | null) ?? null,
        location: (b.location as string | null) ?? null,
        region: (b.Region as string | null) ?? null,
      })),
    ),
    activeBreweryId,
  }
}

/**
 * Server: confirm the access token belongs to a content admin, or brewery staff
 * assigned to `breweryId` (staff_brewery_id or profile_staff_breweries).
 */
export async function assertCanAccessStaffBrewery(
  breweryId: string,
  accessToken: string | null | undefined,
): Promise<
  | { ok: true; userId: string; isContentAdmin: boolean }
  | { ok: false; error: string }
> {
  const access = await getProfileFromAccessToken(accessToken)
  if (!access.ok) return access

  if (access.profile.admin) {
    return { ok: true, userId: access.userId, isContentAdmin: true }
  }

  if (!access.profile.brewery_admin) {
    return { ok: false, error: 'Not authorized' }
  }

  if (access.profile.staff_brewery_id === breweryId) {
    return { ok: true, userId: access.userId, isContentAdmin: false }
  }

  const client = getServerActionClient(accessToken)
  const { data: membership, error } = await client
    .from('profile_staff_breweries')
    .select('brewery_id')
    .eq('user_id', access.userId)
    .eq('brewery_id', breweryId)
    .maybeSingle()

  if (error) {
    console.warn('profile_staff_breweries check failed:', error.message)
  }

  if (membership?.brewery_id === breweryId) {
    return { ok: true, userId: access.userId, isContentAdmin: false }
  }

  return { ok: false, error: 'Not authorized for this brewery' }
}

/** Persist the staff user's active brewery selection. */
export async function setActiveStaffBreweryClient(breweryId: string): Promise<{ error: string | null }> {
  const supabase = getSupabaseBrowser()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not signed in' }

  const { error } = await supabase
    .from('profiles')
    .update({ staff_brewery_id: breweryId })
    .eq('id', user.id)

  return { error: error?.message ?? null }
}
