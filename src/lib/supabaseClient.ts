import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const rawAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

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
