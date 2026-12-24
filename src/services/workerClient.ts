import { supabase } from '../lib/supabaseClient';

export const CLOUD_FALLBACK_ENDPOINT = 'https://miki-cloud-fallback.mavxon.workers.dev';

export async function getWorkerAccessToken(): Promise<string> {
  if (!supabase) return '';
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? '';
}

// Never forward a session to a user-configured proxy or a local model endpoint.
export const fetchWithWorkerAuth: typeof fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url !== CLOUD_FALLBACK_ENDPOINT && !url.startsWith(CLOUD_FALLBACK_ENDPOINT + '/')) {
    return fetch(input, init);
  }
  const token = await getWorkerAccessToken();
  if (!token) return fetch(input, init);
  const headers = new Headers(init?.headers);
  headers.set('Authorization', 'Bearer ' + token);
  return fetch(input, { ...init, headers, redirect: 'error' });
};
