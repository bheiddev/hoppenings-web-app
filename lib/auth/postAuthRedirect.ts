import type { Profile } from '@/types/supabase'
import {
  canAccessAdminShell,
  canAccessBreweryStaffAdmin,
  canAccessContentAdmin,
} from '@/lib/auth/adminAccess'

/** Where to send a user after successful auth. */
export function getPostAuthPath(profile: Profile | null | undefined, next?: string | null): string {
  if (next && next.startsWith('/') && !next.startsWith('//')) {
    if (next === '/admin' || next.startsWith('/admin/')) {
      if (!canAccessAdminShell(profile)) return '/profile'
      if (canAccessContentAdmin(profile) && (next === '/admin' || next === '/admin/')) {
        return '/admin/content'
      }
      return next
    }
    // Legacy /staff → /admin for brewery staff.
    if (next === '/staff' || next.startsWith('/staff/')) {
      return canAccessBreweryStaffAdmin(profile) || canAccessContentAdmin(profile)
        ? '/admin'
        : '/profile'
    }
    return next
  }

  if (canAccessContentAdmin(profile)) return '/admin/content'
  if (canAccessBreweryStaffAdmin(profile)) return '/admin'
  return '/profile'
}

export {
  canAccessAdminShell,
  canAccessBreweryStaffAdmin,
  canAccessContentAdmin,
  isStaffBreweryManager,
} from '@/lib/auth/adminAccess'
