import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { supabase } from '@/lib/supabase'

/**
 * Same read pattern as platform admin libs: prefer service role, else anon.
 */
export function getServerReadClient(): SupabaseClient {
  return getSupabaseAdmin() ?? supabase
}

/**
 * Server client for staff/admin actions.
 * Prefer service role (bypasses RLS). Otherwise use the caller's JWT with the
 * anon key — same public keys the browser already uses.
 */
export function getServerActionClient(accessToken?: string | null): SupabaseClient {
  const admin = getSupabaseAdmin()
  if (admin) return admin

  const token = accessToken?.trim()
  if (!token) return supabase

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return supabase

  return createClient(url, anonKey, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })
}
