import { createClient } from '@supabase/supabase-js'

// Public Supabase configuration — prefers environment variables (VITE_SUPABASE_URL,
// VITE_SUPABASE_ANON_KEY) and falls back to the existing public project URL and
// publishable anon key so production connectivity continues uninterrupted.
// NEVER place service_role keys or private database credentials in frontend code.
const DEFAULT_SUPABASE_URL = 'https://xxabrfeoskaiwhldqhyc.supabase.co'
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_EPME-m5k1dF6n8atFFlpXQ_Dx4UVNtb'

const envUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim()
const envAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()

export const SUPABASE_URL = envUrl || DEFAULT_SUPABASE_URL
export const SUPABASE_KEY = envAnonKey || DEFAULT_SUPABASE_ANON_KEY

export const IS_CUSTOM_ENV_CONFIGURED = Boolean(envUrl && envAnonKey)

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
})

export function getAuthorizedSuperAdminEmail(): string {
  const configured = (import.meta.env.VITE_SUPER_ADMIN_EMAIL || '').trim().toLowerCase()
  return configured || 'menootankumar@gmail.com'
}

export type ShopRecord = {
  id?: string
  user_id?: string
  shop_unique_id: string
  shop_name: string
  owner_name: string
  last_active_at?: string | null
  created_at?: string
}

export type CloudPrintJob = {
  id: string
  shop_unique_id: string
  customer_name: string
  file_url: string
  status: 'pending' | 'processing' | 'printed' | 'rejected' | 'failed'
  client_session_id?: string | null
  created_at?: string
}

/**
 * Checks if a shop's desktop app heartbeat is active (within the last 90 seconds).
 */
export function isShopLive(lastActiveAt?: string | null): boolean {
  if (!lastActiveAt) return false
  const ts = new Date(lastActiveAt).getTime()
  if (Number.isNaN(ts)) return false
  return Date.now() - ts <= 90_000
}

/**
 * Extracts the storage relative path (e.g. "shop_id/171234_doc.pdf")
 * from a Supabase Storage URL.
 */
export function getStoragePathFromUrl(fileUrl: string): string {
  try {
    const u = new URL(fileUrl)
    const marker = '/temp_docs/'
    const idx = u.pathname.indexOf(marker)
    if (idx !== -1) {
      return decodeURIComponent(u.pathname.substring(idx + marker.length))
    }
    const segments = u.pathname.split('/').filter(Boolean)
    return decodeURIComponent(segments.slice(-2).join('/'))
  } catch {
    return ''
  }
}

/**
 * Automatically deletes a customer's temporary document from the temp_docs storage bucket.
 */
export async function deleteTempDoc(fileUrl: string): Promise<boolean> {
  const path = getStoragePathFromUrl(fileUrl)
  if (!path) return false
  try {
    const { error } = await supabase.storage.from('temp_docs').remove([path])
    if (error) {
      console.warn('Failed to delete temp doc from Supabase:', error)
      return false
    }
    return true
  } catch (err) {
    console.warn('Error deleting temp doc:', err)
    return false
  }
}
