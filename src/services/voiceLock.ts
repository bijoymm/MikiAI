/**
 * MIKI Voice Lock (Speaker Verification & Guest Mode)
 * ---------------------------------------------------
 * Keeps MIKI locked to the operator's voice until the operator explicitly
 * switches to Guest Mode (by voice or UI toggle).
 *
 * Layer 1 (Browser, instant, free, works with PC offline):
 *   24-dim spectral + pitch (F0) + centroid + rolloff + ZCR voiceprint
 *   computed directly on 16kHz PCM frames in the browser (cosine similarity).
 * Layer 2 (Voice Commands):
 *   Detects Bengali / Banglish / English commands to enable Guest Mode or
 *   re-lock to the owner's voice.
 * Layer 3 (Optional PC Bridge Neural Engine):
 *   Supports 256-dim deep speaker embeddings via `Resemblyzer` inside
 *   `miki_bridge.py` on Home/Office PC for ~96–99% speaker verification.
 */

export const VOICE_LOCK_SAMPLE_RATE = 16000;
export const VOICE_LOCK_MIN_RMS = 0.006;
export const VOICE_LOCK_ROOM_GATE_RMS = 0.022;
export const VOICE_LOCK_MIN_ENROLL_FRAMES = 10;
export const VOICE_LOCK_DEFAULT_THRESHOLD = 0.70;
export const VOICE_LOCK_HOLD_MS = 1800;

export const STORAGE_KEY_VOICE_PROFILE = 'miki.voiceLock.profile.v1';
export const STORAGE_KEY_VOICE_ENABLED = 'miki.voiceLock.enabled.v1';
export const STORAGE_KEY_VOICE_THRESHOLD = 'miki.voiceLock.threshold.v1';
export const STORAGE_KEY_VOICE_GUEST = 'miki.voiceLock.guest.v1';
export const STORAGE_KEY_VOICE_PIN_HASH = 'miki.voiceLock.pinHash.v1';
export const STORAGE_KEY_VOICE_ROOM_GATE = 'miki.voiceLock.roomGate.v1';

export type VoiceLockCommand = 'guest_on' | 'lock_on';

export interface VoiceProfile {
  version: 1;
  ownerLabel: string;
  sampleRate: number;
  frameCount: number;
  vector: number[]; // L2-normalized 24-dim acoustic voiceprint
  avgPitchHz: number;
  createdAt: string;
}

export interface VoiceBridgeResult {
  type: 'voice_result';
  id: string;
  ok: boolean;
  action: 'status' | 'enroll' | 'verify' | 'clear';
  neuralAvailable: boolean;
  hasProfile: boolean;
  matched?: boolean;
  score?: number;
  message: string;
}

export interface VoiceLockState {
  enabled: boolean;
  guestMode: boolean;
  roomNoiseGate?: boolean;
  threshold: number;
  profile: VoiceProfile | null;
  pinHash?: string;
}

const PIN_SALT = 'miki-owner-voice-lock-v1::';

export async function hashOwnerPin(pin: string): Promise<string> {
  const clean = pin.trim();
  const data = new TextEncoder().encode(`${PIN_SALT}${clean}`);
  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic non-plaintext hash if subtle crypto unavailable (non-HTTPS localhost)
  let h1 = 0xdeadbeef ^ clean.length;
  let h2 = 0x41c6ce57 ^ clean.length;
  for (let i = 0; i < data.length; i++) {
    const ch = data[i];
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function verifyOwnerPin(pin: string, expectedHash?: string): Promise<boolean> {
  if (!expectedHash) return true;
  if (!pin.trim()) return false;
  const candidate = await hashOwnerPin(pin);
  return candidate === expectedHash;
}

const BAND_COUNT = 20;
const MIN_FREQ_HZ = 85;
const MAX_FREQ_HZ = 6200;

function computeFrameRms(samples: Float32Array): number {
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Number.isFinite(samples[i]) ? samples[i] : 0;
    sumSq += v * v;
  }
  return samples.length > 0 ? Math.sqrt(sumSq / samples.length) : 0;
}

/**
 * Estimates fundamental pitch (F0) via normalized autocorrelation across 70–380 Hz.
 * Returns 0 if no clear voiced pitch is detected.
 */
export function estimatePitchHz(
  samples: Float32Array,
  sampleRate = VOICE_LOCK_SAMPLE_RATE
): number {
  const n = Math.min(samples.length, 512);
  if (n < 256) return 0;

  let energy = 0;
  for (let i = 0; i < n; i++) {
    energy += samples[i] * samples[i];
  }
  if (energy < 1e-6) return 0;

  const minLag = Math.max(20, Math.floor(sampleRate / 380));
  const maxLag = Math.min(n - 32, Math.floor(sampleRate / 70));
  let bestLag = 0;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < n - lag; i += 2) {
      const a = samples[i];
      const b = samples[i + lag];
      dot += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB);
    if (denom > 1e-8) {
      const corr = dot / denom;
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }
  }

  if (bestLag === 0 || bestCorr < 0.35) return 0;
  return sampleRate / bestLag;
}

/**
 * Computes log-spaced Goertzel-style band energies + pitch + centroid + rolloff + ZCR
 * for a single active speech frame. Returns null for silent/unvoiced noise frames.
 */
export function extractVoiceFeatures(
  samples: Float32Array,
  sampleRate = VOICE_LOCK_SAMPLE_RATE
): { vector: number[]; pitchHz: number; rms: number } | null {
  if (samples.length < 256) return null;
  const rms = computeFrameRms(samples);
  if (rms < VOICE_LOCK_MIN_RMS) return null;

  const n = Math.min(samples.length, 512);
  // Precompute Hamming-windowed normalized frame so volume changes don't break matching
  const windowed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const w = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (n - 1));
    windowed[i] = (Number.isFinite(samples[i]) ? samples[i] : 0) / Math.max(rms, 1e-4) * w;
  }

  const bands: number[] = [];
  const logMin = Math.log(MIN_FREQ_HZ);
  const logMax = Math.log(MAX_FREQ_HZ);
  let weightedFreqSum = 0;
  let totalEnergy = 0;
  const bandFreqs: number[] = [];

  for (let b = 0; b < BAND_COUNT; b++) {
    const ratio = b / (BAND_COUNT - 1);
    const freq = Math.exp(logMin + ratio * (logMax - logMin));
    bandFreqs.push(freq);
    const omega = (2 * Math.PI * freq) / sampleRate;
    const coeff = 2 * Math.cos(omega);
    let q1 = 0;
    let q2 = 0;
    for (let i = 0; i < n; i++) {
      const q0 = coeff * q1 - q2 + windowed[i];
      q2 = q1;
      q1 = q0;
    }
    const power = Math.max(0, q1 * q1 + q2 * q2 - q1 * q2 * coeff);
    const mag = Math.log1p(Math.sqrt(power) / n * 12);
    bands.push(mag);
    weightedFreqSum += freq * mag;
    totalEnergy += mag;
  }

  // Mean-center band energies (cepstral-like invariance to mic gain/tilt)
  const bandMean = totalEnergy / Math.max(1, BAND_COUNT);
  const normalizedBands = bands.map((v) => v - bandMean);

  const pitchHz = estimatePitchHz(samples.subarray(0, n), sampleRate);
  const pitchNorm = pitchHz > 0 ? Math.min(1, (pitchHz - 70) / 310) * 1.4 : 0;

  const centroidHz = totalEnergy > 1e-6 ? weightedFreqSum / totalEnergy : 0;
  const centroidNorm = Math.min(1, centroidHz / 3200) * 0.9;

  // Spectral rolloff (85% cumulative band energy)
  let cumulative = 0;
  let rolloffHz = MAX_FREQ_HZ;
  const target = totalEnergy * 0.85;
  for (let b = 0; b < BAND_COUNT; b++) {
    cumulative += bands[b];
    if (cumulative >= target) {
      rolloffHz = bandFreqs[b];
      break;
    }
  }
  const rolloffNorm = Math.min(1, rolloffHz / MAX_FREQ_HZ) * 0.7;

  // Zero-crossing rate
  let crossings = 0;
  for (let i = 1; i < n; i++) {
    if ((samples[i] >= 0 && samples[i - 1] < 0) || (samples[i] < 0 && samples[i - 1] >= 0)) {
      crossings += 1;
    }
  }
  const zcrNorm = Math.min(1, (crossings / n) * 4) * 0.6;

  const rawVector = [...normalizedBands, pitchNorm, centroidNorm, rolloffNorm, zcrNorm];
  const vector = l2Normalize(rawVector);

  return { vector, pitchHz, rms };
}

export function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (const v of vec) sumSq += v * v;
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-8) return vec.map(() => 0);
  return vec.map((v) => v / norm);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na * nb);
  if (denom < 1e-8) return 0;
  return Math.max(-1, Math.min(1, dot / denom));
}

/**
 * Builds an enrolled voiceprint from multiple active Float32 audio frames.
 * Returns null if fewer than 3 voiced frames were captured.
 */
export function buildVoiceProfileFromFrames(
  frames: Float32Array[],
  sampleRate = VOICE_LOCK_SAMPLE_RATE,
  ownerLabel = 'Boss',
  minFrames = 3
): VoiceProfile | null {
  const vectors: number[][] = [];
  const pitches: number[] = [];

  for (const frame of frames) {
    // Slide 512-sample windows if frame is large
    const step = 512;
    if (frame.length >= step * 2) {
      for (let offset = 0; offset + step <= frame.length; offset += step) {
        const feat = extractVoiceFeatures(frame.subarray(offset, offset + step), sampleRate);
        if (feat) {
          vectors.push(feat.vector);
          if (feat.pitchHz > 0) pitches.push(feat.pitchHz);
        }
      }
    } else {
      const feat = extractVoiceFeatures(frame, sampleRate);
      if (feat) {
        vectors.push(feat.vector);
        if (feat.pitchHz > 0) pitches.push(feat.pitchHz);
      }
    }
  }

  if (vectors.length < minFrames) return null;

  const dim = vectors[0].length;
  const mean = new Array<number>(dim).fill(0);
  for (const v of vectors) {
    for (let i = 0; i < dim; i++) mean[i] += v[i] / vectors.length;
  }

  const avgPitchHz =
    pitches.length > 0
      ? Math.round(pitches.reduce((acc, p) => acc + p, 0) / pitches.length)
      : 0;

  return {
    version: 1,
    ownerLabel,
    sampleRate,
    frameCount: vectors.length,
    vector: l2Normalize(mean),
    avgPitchHz,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Scores a live audio frame against the enrolled voiceprint.
 * Combines cosine similarity with a gentle pitch-difference penalty when both
 * the owner profile and current frame carry clear voiced pitch.
 */
export function scoreVoiceMatch(
  profile: VoiceProfile,
  samples: Float32Array,
  sampleRate = VOICE_LOCK_SAMPLE_RATE
): { matched: boolean; score: number; active: boolean; pitchHz: number } {
  const feat = extractVoiceFeatures(samples, sampleRate);
  if (!feat) {
    return { matched: false, score: 0, active: false, pitchHz: 0 };
  }

  let sim = cosineSimilarity(profile.vector, feat.vector);
  if (profile.avgPitchHz > 0 && feat.pitchHz > 0) {
    const pitchRatio =
      Math.max(profile.avgPitchHz, feat.pitchHz) /
      Math.min(profile.avgPitchHz, feat.pitchHz);
    if (pitchRatio > 1.38) {
      // Penalize dramatically higher/lower fundamental pitch (e.g. different speaker gender/register)
      sim -= Math.min(0.28, (pitchRatio - 1.38) * 0.42);
    }
  }

  const bounded = Math.max(0, Math.min(1, sim));
  return {
    matched: bounded >= VOICE_LOCK_DEFAULT_THRESHOLD,
    score: Math.round(bounded * 100) / 100,
    active: true,
    pitchHz: Math.round(feat.pitchHz),
  };
}

const GUEST_ON_BN = [
  'অন্য ভয়েস',
  'অন্য ভয়েস',
  'অন্যদের কমান্ড',
  'সব ভয়েস',
  'সব ভয়েস',
  'সবাইকে শোনো',
  'গেস্ট মোড অন',
  'গেস্ট মোড চালু',
  'ভয়েস লক খোলো',
  'ভয়েস লক খোলো',
  'লক খোলো',
  'আনলক করো',
];

const LOCK_ON_BN = [
  'শুধু আমার ভয়েস',
  'শুধু আমার ভয়েস',
  'শুধু আমার কমান্ড',
  'গেস্ট মোড বন্ধ',
  'অন্য ভয়েস বন্ধ',
  'অন্য ভয়েস বন্ধ',
  'ভয়েস লক করো',
  'ভয়েস লক করো',
  'লক করো',
];

const GUEST_ON_EN: RegExp[] = [
  /\ballow\s+other\s+voices?\b/,
  /\baccept\s+other\s+voices?\b/,
  /\ballow\s+everyone\b/,
  /\blisten\s+to\s+everyone\b/,
  /\bguest\s+mode\s+(on|enable|enabled|start)\b/,
  /\bunlock\s+voice\b/,
  /\bonno\s+voice\s+(allow|on|chalu|nao|nibe)\b/,
  /\bvoice\s+lock\s+(khulo|off|bondho|unlock)\b/,
];

const LOCK_ON_EN: RegExp[] = [
  /\block\s+voice\b/,
  /\bonly\s+my\s+voice\b/,
  /\bowner\s+only\b/,
  /\bguest\s+mode\s+(off|disable|disabled|stop)\b/,
  /\bshudhu\s+amar\s+voice\b/,
  /\bvoice\s+lock\s+(koro|on|chalu)\b/,
  /\bonno\s+voice\s+(bondho|off)\b/,
];

export function detectVoiceLockCommand(transcript: string): VoiceLockCommand | null {
  const normalized = transcript
    .toLowerCase()
    .replace(/[.,!?;:"'`()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return null;

  for (const phrase of LOCK_ON_BN) {
    if (normalized.includes(phrase)) return 'lock_on';
  }
  for (const re of LOCK_ON_EN) {
    if (re.test(normalized)) return 'lock_on';
  }
  for (const phrase of GUEST_ON_BN) {
    if (normalized.includes(phrase)) return 'guest_on';
  }
  for (const re of GUEST_ON_EN) {
    if (re.test(normalized)) return 'guest_on';
  }
  return null;
}

export function parseVoiceBridgeResult(raw: unknown): VoiceBridgeResult | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const r = obj as Record<string, unknown>;
  if (r.type !== 'voice_result') return null;
  const action =
    r.action === 'enroll' || r.action === 'verify' || r.action === 'clear'
      ? r.action
      : 'status';
  return {
    type: 'voice_result',
    id: typeof r.id === 'string' ? r.id : '',
    ok: Boolean(r.ok),
    action,
    neuralAvailable: Boolean(r.neuralAvailable),
    hasProfile: Boolean(r.hasProfile),
    matched: typeof r.matched === 'boolean' ? r.matched : undefined,
    score: typeof r.score === 'number' ? r.score : undefined,
    message: typeof r.message === 'string' ? r.message : '',
  };
}

export function loadVoiceLockState(): VoiceLockState {
  try {
    const rawProfile = window.localStorage.getItem(STORAGE_KEY_VOICE_PROFILE);
    const parsedProfile = rawProfile ? (JSON.parse(rawProfile) as VoiceProfile) : null;
    const validProfile =
      parsedProfile &&
      parsedProfile.version === 1 &&
      Array.isArray(parsedProfile.vector) &&
      parsedProfile.vector.length > 0
        ? parsedProfile
        : null;

    const enabledRaw = window.localStorage.getItem(STORAGE_KEY_VOICE_ENABLED);
    const guestRaw = window.localStorage.getItem(STORAGE_KEY_VOICE_GUEST);
    const roomGateRaw = window.localStorage.getItem(STORAGE_KEY_VOICE_ROOM_GATE);
    const pinHash = window.localStorage.getItem(STORAGE_KEY_VOICE_PIN_HASH) || undefined;
    const thresholdRaw = Number(window.localStorage.getItem(STORAGE_KEY_VOICE_THRESHOLD));
    const threshold =
      Number.isFinite(thresholdRaw) && thresholdRaw >= 0.5 && thresholdRaw <= 0.95
        ? thresholdRaw
        : VOICE_LOCK_DEFAULT_THRESHOLD;

    return {
      profile: validProfile,
      enabled: enabledRaw === 'true' && validProfile !== null,
      guestMode: guestRaw === 'true',
      roomNoiseGate: roomGateRaw === 'true',
      threshold,
      pinHash,
    };
  } catch {
    return {
      profile: null,
      enabled: false,
      guestMode: false,
      roomNoiseGate: false,
      threshold: VOICE_LOCK_DEFAULT_THRESHOLD,
      pinHash: undefined,
    };
  }
}

export function saveVoiceLockState(state: VoiceLockState): void {
  try {
    if (state.profile) {
      window.localStorage.setItem(STORAGE_KEY_VOICE_PROFILE, JSON.stringify(state.profile));
    } else {
      window.localStorage.removeItem(STORAGE_KEY_VOICE_PROFILE);
    }
    if (state.pinHash) {
      window.localStorage.setItem(STORAGE_KEY_VOICE_PIN_HASH, state.pinHash);
    } else {
      window.localStorage.removeItem(STORAGE_KEY_VOICE_PIN_HASH);
    }
    window.localStorage.setItem(STORAGE_KEY_VOICE_ENABLED, String(state.enabled));
    window.localStorage.setItem(STORAGE_KEY_VOICE_GUEST, String(state.guestMode));
    window.localStorage.setItem(STORAGE_KEY_VOICE_ROOM_GATE, String(Boolean(state.roomNoiseGate)));
    window.localStorage.setItem(STORAGE_KEY_VOICE_THRESHOLD, String(state.threshold));
  } catch {
    // Ignore storage quota or private mode failures
  }
}
