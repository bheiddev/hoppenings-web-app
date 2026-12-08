import { getServerActionClient, getServerReadClient } from '@/lib/supabaseServer'
import type { Profile } from '@/types/supabase'

export type BreweryEditorAccess =
  | {
      ok: true
      userId: string
      profile: Pick<Profile, 'admin' | 'brewery_admin' | 'staff_brewery_id'>
    }
  | { ok: false; error: string }

/**
 * Verify a browser access token and confirm the user may edit `breweryId`
 * (site admin, or brewery staff with brewery_admin + matching assignment).
 */
export async function assertCanEditBrewery(
  breweryId: string,
  accessToken: string | null | undefined
): Promise<BreweryEditorAccess> {
  const access = await getProfileFromAccessToken(accessToken)
  if (!access.ok) return access

  const { profile } = access
  const isContentAdmin = Boolean(profile.admin)
  if (isContentAdmin) return access

  if (!profile.brewery_admin) {
    return { ok: false, error: 'Not authorized to edit this brewery' }
  }

  if (profile.staff_brewery_id === breweryId) return access

  const client = getServerActionClient(accessToken)
  const { data: membership } = await client
    .from('profile_staff_breweries')
    .select('brewery_id')
    .eq('user_id', access.userId)
    .eq('brewery_id', breweryId)
    .maybeSingle()

  if (membership?.brewery_id === breweryId) return access

  return { ok: false, error: 'Not authorized to edit this brewery' }
}

/**
 * Resolve the signed-in profile from a browser access token.
 * Uses service role when available; otherwise the same anon key + JWT as the browser.
 */
export async function getProfileFromAccessToken(
  accessToken: string | null | undefined
): Promise<BreweryEditorAccess> {
  const token = accessToken?.trim()
  if (!token) return { ok: false, error: 'Not signed in' }

  const client = getServerActionClient(token)

  const {
    data: { user },
    error: userError,
  } = await client.auth.getUser(token)

  if (userError || !user) {
    return { ok: false, error: 'Not signed in' }
  }

  const read = getServerReadClient()
  const { data: profile, error: profileError } = await read
    .from('profiles')
    .select('admin, brewery_admin, staff_brewery_id')
    .eq('id', user.id)
    .maybeSingle()

  if (profileError) {
    // Anon + JWT fallback if public profiles select is allowed for the user.
    const { data: ownProfile, error: ownError } = await client
      .from('profiles')
      .select('admin, brewery_admin, staff_brewery_id')
      .eq('id', user.id)
      .maybeSingle()

    if (ownError) {
      console.error('Error loading profile from access token:', profileError, ownError)
      return { ok: false, error: 'Could not verify permissions' }
    }
    if (!ownProfile) return { ok: false, error: 'Profile not found' }

    return {
      ok: true,
      userId: user.id,
      profile: {
        admin: ownProfile.admin,
        brewery_admin: ownProfile.brewery_admin,
        staff_brewery_id: ownProfile.staff_brewery_id,
      },
    }
  }

  if (!profile) return { ok: false, error: 'Profile not found' }

  return {
    ok: true,
    userId: user.id,
    profile: {
      admin: profile.admin,
      brewery_admin: profile.brewery_admin,
      staff_brewery_id: profile.staff_brewery_id,
    },
  }
}
