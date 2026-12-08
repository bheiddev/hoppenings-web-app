import type { Profile } from '@/types/supabase'

type ProfileAccessFields = Pick<
  Profile,
  'admin' | 'brewery_admin' | 'staff_brewery_id'
> | null | undefined

/** Site content admin (`/admin` full tabs) — `profiles.admin`. */
export function canAccessContentAdmin(profile: ProfileAccessFields): boolean {
  return Boolean(profile?.admin)
}

/**
 * Brewery staff admin (Beta `/admin` tabs) — `profiles.brewery_admin`.
 * Assigned breweries come from `staff_brewery_id` ∪ `profile_staff_breweries`.
 */
export function canAccessBreweryStaffAdmin(profile: ProfileAccessFields): boolean {
  return Boolean(profile?.brewery_admin)
}

/** Staff-only (not also a platform content admin). */
export function isBreweryStaffOnly(profile: ProfileAccessFields): boolean {
  return canAccessBreweryStaffAdmin(profile) && !canAccessContentAdmin(profile)
}

export function isStaffBreweryManager(profile: ProfileAccessFields): boolean {
  return Boolean(profile?.staff_brewery_id || profile?.brewery_admin)
}

/** Content admin or brewery staff may enter `/admin`. */
export function canAccessAdminShell(profile: ProfileAccessFields): boolean {
  return canAccessContentAdmin(profile) || canAccessBreweryStaffAdmin(profile)
}
