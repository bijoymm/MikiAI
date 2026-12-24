import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const viteEnv =
  typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : undefined;
const configuredUrl = typeof viteEnv?.VITE_SUPABASE_URL === 'string' ? viteEnv.VITE_SUPABASE_URL.trim() : '';
const configuredKey =
  typeof viteEnv?.VITE_SUPABASE_ANON_KEY === 'string' ? viteEnv.VITE_SUPABASE_ANON_KEY.trim() : '';

// The publishable key identifies this public client. Authorization uses the user's JWT and RLS.
const useDefaultProject = !configuredUrl && !configuredKey;
const rawUrl = useDefaultProject ? 'https://asncbwurhbcvmxoskekq.supabase.co' : configuredUrl;
const rawAnonKey = useDefaultProject ? 'sb_publishable_yYA-hZlzpmWCSeo_LObzMw_ogUkBjlG' : configuredKey;

function hasValidSupabaseUrl(value: string): boolean {
  if (!value || value === 'MY_SUPABASE_URL') return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function hasValidAnonKey(value: string): boolean {
  return value.length > 0 && value !== 'MY_SUPABASE_ANON_KEY';
}

export const isSupabaseConfigured =
  hasValidSupabaseUrl(rawUrl) && hasValidAnonKey(rawAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;
