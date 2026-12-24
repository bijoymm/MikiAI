/**
 * MIKI Command PIN Gate (Salted SHA-256 via Web Crypto)
 * -----------------------------------------------------
 * Lets the dashboard open directly without a login wall, while protecting
 * all commands (voice, text, quick actions, agent edits, video renders)
 * behind a user-chosen PIN.
 *
 * Security notes:
 *   - No hardcoded default PIN
 *   - Never stores plaintext PIN (stores random 16-byte salt + SHA-256 hash)
 *   - Unlocked state stays in React memory only (never persisted)
 */

export const COMMAND_PIN_STORAGE_KEY = 'miki.commandPin.v1';
export const COMMAND_PIN_ENABLED_STORAGE_KEY = 'miki.commandPinEnabled.v1';
export const COMMAND_PIN_MIN_LENGTH = 4;
export const COMMAND_PIN_MAX_LENGTH = 8;

export function isCommandPinEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(COMMAND_PIN_ENABLED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setCommandPinEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(COMMAND_PIN_ENABLED_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export interface StoredCommandPin {
  saltHex: string;
  hashHex: string;
  updatedAt: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateSaltHex(length = 16): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

/** Constant-time string comparison to avoid timing side-channels. */
function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function validatePinFormat(rawPin: string): { ok: boolean; error?: string } {
  const pin = String(rawPin ?? '').trim();
  if (!/^\d+$/.test(pin)) {
    return { ok: false, error: 'PIN must contain digits only (0-9).' };
  }
  if (pin.length < COMMAND_PIN_MIN_LENGTH || pin.length > COMMAND_PIN_MAX_LENGTH) {
    return {
      ok: false,
      error: `PIN must be ${COMMAND_PIN_MIN_LENGTH} to ${COMMAND_PIN_MAX_LENGTH} digits.`,
    };
  }
  return { ok: true };
}

export async function hashCommandPinWithSalt(pin: string, saltHex: string): Promise<string> {
  const input = new TextEncoder().encode(`${saltHex}::miki-cmd-pin-v1::${pin.trim()}`);
  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    const digest = await crypto.subtle.digest('SHA-256', input);
    return bytesToHex(new Uint8Array(digest));
  }
  // Fallback deterministic non-plaintext digest when subtle crypto is unavailable (non-HTTPS)
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export function loadStoredCommandPin(): StoredCommandPin | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(COMMAND_PIN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCommandPin>;
    if (typeof parsed.saltHex === 'string' && typeof parsed.hashHex === 'string' && parsed.hashHex.length >= 16) {
      return {
        saltHex: parsed.saltHex,
        hashHex: parsed.hashHex,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function hasStoredCommandPin(): boolean {
  return loadStoredCommandPin() !== null;
}

export async function createOrUpdateCommandPin(pin: string): Promise<{ ok: boolean; error?: string; stored?: StoredCommandPin }> {
  const check = validatePinFormat(pin);
  if (!check.ok) return check;
  const saltHex = generateSaltHex(16);
  const hashHex = await hashCommandPinWithSalt(pin, saltHex);
  const stored: StoredCommandPin = {
    saltHex,
    hashHex,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(COMMAND_PIN_STORAGE_KEY, JSON.stringify(stored));
  }
  return { ok: true, stored };
}

export async function verifyStoredCommandPin(pin: string, record?: StoredCommandPin | null): Promise<boolean> {
  const target = record ?? loadStoredCommandPin();
  if (!target) return false;
  if (!String(pin ?? '').trim()) return false;
  const candidate = await hashCommandPinWithSalt(pin, target.saltHex);
  return timingSafeEqualHex(candidate, target.hashHex);
}
