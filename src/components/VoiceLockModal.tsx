import {
  Check,
  Copy,
  KeyRound,
  Lock,
  Mic,
  Shield,
  ShieldCheck,
  Trash2,
  Unlock,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  buildVoiceProfileFromFrames,
  hashOwnerPin,
  scoreVoiceSession,
  verifyOwnerPin,
  VOICE_LOCK_DEFAULT_THRESHOLD,
  VOICE_LOCK_MIN_ENROLL_FRAMES,
  VOICE_LOCK_SAMPLE_RATE,
  type VoiceBridgeResult,
  type VoiceLockState,
  type VoiceProfile,
} from '../services/voiceLock';
import {
  applyGentleMicGain,
  bytesToBase64,
  computeRms,
  downsampleFloat32,
  float32ToInt16Pcm,
} from '../services/geminiLiveAudio';

interface VoiceLockModalProps {
  open: boolean;
  onClose: () => void;
  state: VoiceLockState;
  onUpdateState: (next: VoiceLockState) => void;
  pcOnline: boolean;
  neuralStatus: VoiceBridgeResult | null;
  onCheckNeuralStatus?: () => void;
  onEnrollNeuralPc?: (audioPcm16Base64: string) => Promise<VoiceBridgeResult>;
  onClearNeuralPc?: () => Promise<void>;
}

const NEURAL_PIP_CMD = 'pip install resemblyzer torch numpy';

export function VoiceLockModal({
  open,
  onClose,
  state,
  onUpdateState,
  pcOnline,
  neuralStatus,
  onCheckNeuralStatus,
  onEnrollNeuralPc,
  onClearNeuralPc,
}: VoiceLockModalProps) {
  const [recording, setRecording] = useState(false);
  const [testing, setTesting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [liveRms, setLiveRms] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');
  const [copiedCmd, setCopiedCmd] = useState(false);

  // Owner PIN security gate (prevents anyone on an open logged-in browser from deleting/replacing owner voice)
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinError, setPinError] = useState('');

  const cleanupRef = useRef<(() => void) | null>(null);
  const onCheckNeuralStatusRef = useRef(onCheckNeuralStatus);

  useEffect(() => {
    onCheckNeuralStatusRef.current = onCheckNeuralStatus;
  }, [onCheckNeuralStatus]);

  // STRICTLY keyed on `[open]` so re-renders (recording progress, telemetry ticks, etc.)
  // NEVER cancel an active 4-second microphone recording!
  useEffect(() => {
    if (!open) {
      cleanupRef.current?.();
      cleanupRef.current = null;
      setPinUnlocked(false);
      setPinInput('');
      setPinError('');
      setRecording(false);
      setTesting(false);
      setProgress(0);
      setLiveRms(0);
      return;
    }
    onCheckNeuralStatusRef.current?.();
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const hasExistingPin = Boolean(state.pinHash);
  const controlsProtected = hasExistingPin && !pinUnlocked;

  const stopCapture = () => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    setRecording(false);
    setTesting(false);
    setLiveRms(0);
  };

  const handleUnlockWithPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    const ok = await verifyOwnerPin(pinInput, state.pinHash);
    if (!ok) {
      setPinError('ভুল PIN! সঠিক Owner PIN দিন।');
      return;
    }
    setPinUnlocked(true);
    setPinInput('');
    setStatusMsg('Settings unlocked for this session. Closing this window locks it again.');
  };

  const handleSetOwnerPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    const clean = newPin.trim();
    if (!/^\d{4,8}$/.test(clean)) {
      setPinError('PIN অবশ্যই ৪ থেকে ৮ সংখ্যার হতে হবে।');
      return;
    }
    if (clean !== confirmPin.trim()) {
      setPinError('দুটি PIN মেলেনি।');
      return;
    }
    const pinHash = await hashOwnerPin(clean);
    onUpdateState({ ...state, pinHash });
    setNewPin('');
    setConfirmPin('');
    setPinUnlocked(true);
    setStatusMsg('Owner PIN saved! এখন আপনার ভয়েস ছাড়া কেউ ডিলিট বা পরিবর্তন করতে পারবে না।');
  };

  const captureMicSeconds = async (
    durationMs: number,
    onDone: (frames: Float32Array[], mergedPcm16Base64: string, peakRms: number, durationSec: number) => void
  ) => {
    stopCapture();
    setProgress(0);
    setStatusMsg('মাইকের কাছে এসে ৪ সেকেন্ড স্বাভাবিকভাবে কথা বলুন (বাংলা বা ইংরেজি)...');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setStatusMsg('Microphone access is unavailable in this browser context.');
      setRecording(false);
      setTesting(false);
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        setStatusMsg('Microphone permission denied. ব্রাউজারে মাইক্রোফোন Allow করুন।');
        setRecording(false);
        setTesting(false);
        return;
      }
    }

    const AudioCtx =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      stream.getTracks().forEach((t) => t.stop());
      setStatusMsg('Web Audio API is unavailable in this browser.');
      setRecording(false);
      setTesting(false);
      return;
    }

    let ctx: AudioContext;
    try {
      ctx = new AudioCtx();
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      setStatusMsg('Could not start audio engine.');
      setRecording(false);
      setTesting(false);
      return;
    }
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Continue
      }
    }

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const timeBuf = new Float32Array(analyser.fftSize);

    const startMs = Date.now();
    let peakRms = 0;
    let finished = false;
    let progressTimer: number | null = null;
    let endTimer: number | null = null;

    const splitIntoFrames = (samples16k: Float32Array): Float32Array[] => {
      const out: Float32Array[] = [];
      const frameLen = 1024;
      for (let off = 0; off + 512 <= samples16k.length; off += frameLen) {
        const slice = samples16k.subarray(off, Math.min(samples16k.length, off + frameLen));
        const rms = computeRms(slice);
        if (rms > peakRms) peakRms = rms;
        const gained = applyGentleMicGain(slice, rms);
        out.push(new Float32Array(gained));
      }
      return out;
    };

    const emitDecoded = (frames: Float32Array[], durationSec: number) => {
      const totalLen = frames.reduce((acc, f) => acc + f.length, 0);
      const merged = new Float32Array(totalLen);
      let offset = 0;
      for (const f of frames) {
        merged.set(f, offset);
        offset += f.length;
      }
      const pcm16 = float32ToInt16Pcm(merged);
      const base64 = bytesToBase64(
        new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength)
      );
      setProgress(100);
      setLiveRms(0);
      onDone(frames, base64, peakRms, durationSec);
    };

    const cleanupMedia = () => {
      if (progressTimer !== null) window.clearInterval(progressTimer);
      if (endTimer !== null) window.clearTimeout(endTimer);
      try {
        source.disconnect();
        analyser.disconnect();
      } catch {
        // Ignore
      }
      stream.getTracks().forEach((t) => t.stop());
      cleanupRef.current = null;
    };

    progressTimer = window.setInterval(() => {
      const elapsed = Date.now() - startMs;
      setProgress(Math.min(100, Math.round((elapsed / durationMs) * 100)));
      analyser.getFloatTimeDomainData(timeBuf);
      const rms = computeRms(timeBuf);
      if (rms > peakRms) peakRms = rms;
      setLiveRms(Math.min(1, rms * 8));
    }, 80);

    // Primary path: raw Web Audio PCM (EXACT same pipeline as live Gemini voice verification —
    // avoids Opus lossy codec mismatch that lowered owner match scores!)
    if (typeof ctx.createScriptProcessor === 'function') {
      try {
        const processor = ctx.createScriptProcessor(4096, 1, 1);
        const silent = ctx.createGain();
        silent.gain.value = 0;
        const frames: Float32Array[] = [];

        const finishRawPcm = () => {
          if (finished) return;
          finished = true;
          processor.onaudioprocess = null;
          try {
            processor.disconnect();
            silent.disconnect();
          } catch {
            // Ignore
          }
          const elapsedSec = Math.max(0.1, (Date.now() - startMs) / 1000);
          cleanupMedia();
          void ctx.close().catch(() => {});
          emitDecoded(frames, elapsedSec);
        };

        processor.onaudioprocess = (ev) => {
          if (finished) return;
          const ch = ev.inputBuffer.getChannelData(0);
          const resampled = downsampleFloat32(
            ch,
            ev.inputBuffer.sampleRate || ctx.sampleRate || VOICE_LOCK_SAMPLE_RATE,
            VOICE_LOCK_SAMPLE_RATE
          );
          const rawRms = computeRms(resampled);
          if (rawRms > peakRms) peakRms = rawRms;
          frames.push(new Float32Array(applyGentleMicGain(resampled, rawRms)));
        };

        source.connect(processor);
        processor.connect(silent);
        silent.connect(ctx.destination);
        cleanupRef.current = finishRawPcm;
        endTimer = window.setTimeout(finishRawPcm, durationMs);
        return;
      } catch {
        // Fall through to MediaRecorder fallback below
      }
    }

    // Fallback path: MediaRecorder -> decodeAudioData
    if (typeof MediaRecorder !== 'undefined') {
      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const mimeType = preferredTypes.find((t) => {
        try {
          return MediaRecorder.isTypeSupported(t);
        } catch {
          return false;
        }
      });

      try {
        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onstop = () => {
          if (finished) return;
          finished = true;
          const elapsedSec = Math.max(0.1, (Date.now() - startMs) / 1000);
          cleanupMedia();
          void (async () => {
            try {
              const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' });
              const arrBuf = await blob.arrayBuffer();
              const decoded = await ctx.decodeAudioData(arrBuf);
              const rawChannel = decoded.getChannelData(0);
              const resampled = downsampleFloat32(
                rawChannel,
                decoded.sampleRate || ctx.sampleRate || VOICE_LOCK_SAMPLE_RATE,
                VOICE_LOCK_SAMPLE_RATE
              );
              const frames = splitIntoFrames(resampled);
              await ctx.close().catch(() => {});
              emitDecoded(frames, decoded.duration || elapsedSec);
            } catch {
              await ctx.close().catch(() => {});
              emitDecoded([], elapsedSec);
            }
          })();
        };

        const stopRecorder = () => {
          if (recorder.state !== 'inactive') {
            try {
              recorder.stop();
            } catch {
              finished = true;
              cleanupMedia();
              void ctx.close().catch(() => {});
              emitDecoded([], (Date.now() - startMs) / 1000);
            }
          }
        };

        recorder.start(200);
        cleanupRef.current = stopRecorder;
        endTimer = window.setTimeout(stopRecorder, durationMs);
        return;
      } catch {
        // Nothing else available
      }
    }

    cleanupMedia();
    void ctx.close().catch(() => {});
    emitDecoded([], 0.1);
  };

  const handleEnroll = async () => {
    if (controlsProtected) return;
    if (!hasExistingPin && !/^\d{4,8}$/.test(newPin.trim())) {
      setPinError('প্রথমে একটি ৪–৮ সংখ্যার Owner PIN সেট করুন (যাতে অন্য কেউ আপনার ভয়েস মুছে ফেলতে না পারে)।');
      return;
    }

    let nextPinHash = state.pinHash;
    if (!hasExistingPin) {
      if (newPin.trim() !== confirmPin.trim()) {
        setPinError('দুটি PIN মেলেনি।');
        return;
      }
      nextPinHash = await hashOwnerPin(newPin.trim());
      setPinError('');
    }

    setRecording(true);
    await captureMicSeconds(4200, (frames, mergedPcm16Base64, peakRms, durationSec) => {
      setRecording(false);
      const profile: VoiceProfile | null = buildVoiceProfileFromFrames(
        frames,
        VOICE_LOCK_SAMPLE_RATE,
        'Boss',
        VOICE_LOCK_MIN_ENROLL_FRAMES
      );
      if (!profile) {
        setStatusMsg(
          `পর্যাপ্ত পরিষ্কার কণ্ঠ পাওয়া যায়নি (${durationSec.toFixed(1)}s recorded, peak RMS ${peakRms.toFixed(3)})। মাইক্রোফোনের কাছে এসে টানা ৪ সেকেন্ড জোরে ও স্পষ্টভাবে কথা বলুন (যেমন: "আমি মিকির বস, শুধু আমার কমান্ড শুনবে")।`
        );
        return;
      }
      onUpdateState({
        ...state,
        profile,
        enabled: true,
        guestMode: false,
        pinHash: nextPinHash,
      });
      setNewPin('');
      setConfirmPin('');
      setPinUnlocked(true);
      setStatusMsg(
        `Saved Owner Voiceprint (${durationSec.toFixed(1)}s · ${profile.frameCount} speech frames · ~${profile.avgPitchHz || '?'} Hz). Voice Lock + PIN এখন ON! এখন "Test Match" দিয়ে চেক করুন।`
      );

      if (pcOnline && neuralStatus?.neuralAvailable && onEnrollNeuralPc) {
        setStatusMsg('Browser voiceprint saved! Syncing neural voiceprint to PC bridge...');
        void onEnrollNeuralPc(mergedPcm16Base64)
          .then((res) => {
            setStatusMsg(
              res.ok
                ? `Both Browser + PC Neural (${res.message || 'Resemblyzer'}) voiceprints saved!`
                : `Browser voiceprint saved. PC Neural: ${res.message}`
            );
          })
          .catch(() => {
            setStatusMsg('Browser voiceprint saved! (PC neural enrollment skipped.)');
          });
      }
    });
  };

  const handleTestVoice = async () => {
    if (!state.profile) return;
    setTesting(true);
    await captureMicSeconds(2400, (frames, _b64, peakRms) => {
      setTesting(false);
      const res = scoreVoiceSession(
        state.profile!,
        frames,
        VOICE_LOCK_SAMPLE_RATE,
        state.threshold
      );
      if (res.activeFrames < 2) {
        setStatusMsg(`কোনো পরিষ্কার কথা পাওয়া যায়নি (peak RMS ${peakRms.toFixed(3)})। মাইকের কাছে এসে স্বাভাবিকভাবে বলুন।`);
        return;
      }
      setStatusMsg(
        res.matched
          ? `MATCHED (${Math.round(res.score * 100)}% vs ${Math.round(state.threshold * 100)}% threshold · ${res.voicedFrames} voiced frames) — মিকি আপনার কণ্ঠ চিনতে পেরেছে!`
          : `BLOCKED (${Math.round(res.score * 100)}% vs ${Math.round(state.threshold * 100)}% threshold) — Sensitivity একটু কমান (যেমন 55–62%) অথবা Re-Enroll (4s) দিন।`
      );
    });
  };

  const handleClear = () => {
    if (controlsProtected) return;
    stopCapture();
    onUpdateState({
      ...state,
      profile: null,
      enabled: false,
      guestMode: false,
      pinHash: undefined,
    });
    setPinUnlocked(false);
    void onClearNeuralPc?.();
    setStatusMsg('Voiceprint & Owner PIN cleared.');
  };

  const handleCopyCmd = () => {
    void navigator.clipboard?.writeText(NEURAL_PIP_CMD).catch(() => {});
    setCopiedCmd(true);
    window.setTimeout(() => setCopiedCmd(false), 1500);
  };

  const isLocked = state.enabled && Boolean(state.profile) && !state.guestMode;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="voice-lock-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-sky-400/35 bg-[#081121] p-5 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-sky-400/15 pb-3">
          <div>
            <div className="flex items-center gap-2">
              {isLocked ? (
                <ShieldCheck className="h-5 w-5 text-emerald-300" />
              ) : state.guestMode ? (
                <Users className="h-5 w-5 text-amber-300" />
              ) : (
                <Shield className="h-5 w-5 text-sky-300" />
              )}
              <h2 id="voice-lock-title" className="text-base font-bold text-slate-100">
                Owner Voice Lock &amp; PIN Protection
              </h2>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              শুধু আপনার ভয়েসেই MIKI কমান্ড নেবে, আর Owner PIN ছাড়া কেউ আপনার ভয়েস মুছতে বা বদলাতে পারবে না।
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice lock modal"
            className="rounded-lg border border-sky-400/20 p-1.5 text-slate-400 hover:bg-sky-500/10 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* OWNER PIN PROTECTION GATE */}
        {controlsProtected ? (
          <form
            onSubmit={(e) => void handleUnlockWithPin(e)}
            className="mt-4 rounded-xl border border-amber-400/35 bg-amber-500/8 p-3.5"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
              <Lock className="h-4 w-4" />
              <span>Owner PIN Required to Edit or Delete Voiceprint</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-300/90">
              লগইন খোলা থাকলেও অন্য কেউ যাতে আপনার ভয়েস ডিলিট বা পরিবর্তন করতে না পারে, তাই সেটিংস লক করা আছে।
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                placeholder="Enter Owner PIN"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                className="flex-1 rounded-lg border border-sky-400/25 bg-[#060D1A] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/45 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/30 whitespace-nowrap"
              >
                <Unlock className="h-3.5 w-3.5" />
                Unlock
              </button>
            </div>
            {pinError ? <p className="mt-1.5 text-[11px] text-rose-300">{pinError}</p> : null}
          </form>
        ) : !hasExistingPin ? (
          <form
            onSubmit={(e) => void handleSetOwnerPin(e)}
            className="mt-4 rounded-xl border border-sky-400/25 bg-[#0A1324]/90 p-3.5"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-200">
              <KeyRound className="h-4 w-4" />
              <span>Step 1: Set Owner PIN (4–8 digits)</span>
            </div>
            <p className="mt-1 text-[10.5px] text-slate-400">
              এই PIN ছাড়া লগইন করা ব্রাউজারেও কেউ আপনার ভয়েস ডিলিট বা পরিবর্তন করতে পারবে না।
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                placeholder="New PIN (e.g. 4829)"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                className="rounded-lg border border-sky-400/25 bg-[#060D1A] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                placeholder="Confirm PIN"
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                className="rounded-lg border border-sky-400/25 bg-[#060D1A] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
            {pinError ? <p className="mt-1.5 text-[11px] text-rose-300">{pinError}</p> : null}
          </form>
        ) : (
          <div className="mt-4 flex items-center justify-between rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
            <span className="inline-flex items-center gap-1.5">
              <Unlock className="h-3.5 w-3.5" />
              PIN verified — editing unlocked until you close this dialog.
            </span>
            <button
              type="button"
              onClick={() => setPinUnlocked(false)}
              className="rounded border border-emerald-400/35 px-2 py-0.5 font-mono text-[10px] hover:bg-emerald-500/20"
            >
              Lock Now
            </button>
          </div>
        )}

        {/* Mode Toggles */}
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={!state.profile || controlsProtected}
            onClick={() =>
              onUpdateState({
                ...state,
                enabled: !state.enabled,
                guestMode: !state.enabled ? false : state.guestMode,
              })
            }
            className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors disabled:opacity-40 ${
              isLocked
                ? 'border-emerald-400/50 bg-emerald-500/18 text-emerald-200'
                : 'border-sky-400/20 bg-[#0A1324] text-slate-300 hover:border-sky-400/40'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            {isLocked ? 'Owner Lock: ON' : 'Lock to My Voice'}
          </button>
          <button
            type="button"
            disabled={controlsProtected || !state.profile || !hasExistingPin}
            onClick={() => onUpdateState({ ...state, guestMode: !state.guestMode })}
            className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors disabled:opacity-40 ${
              state.guestMode
                ? 'border-amber-400/50 bg-amber-500/18 text-amber-200'
                : 'border-sky-400/20 bg-[#0A1324] text-slate-300 hover:border-amber-400/40'
            }`}
          >
            <Users className="h-4 w-4" />
            {state.guestMode ? 'Guest chat only' : 'Allow guest chat'}
          </button>
        </div>

        {/* Immediate Room Noise Filter (blocks distant bystander chatter even without a voiceprint) */}
        <button
          type="button"
          onClick={() =>
            onUpdateState({ ...state, roomNoiseGate: !state.roomNoiseGate })
          }
          className={`mt-2 w-full flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
            state.roomNoiseGate
              ? 'border-sky-400/50 bg-sky-500/18 text-sky-100'
              : 'border-sky-400/18 bg-[#0A1324]/75 text-slate-300 hover:border-sky-400/40'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <VolumeX className="h-3.5 w-3.5 text-sky-300" />
            <span>Room Noise Filter (পাশের মানুষের কথা ব্লক)</span>
          </span>
          <span className="font-mono text-[10px] uppercase">
            {state.roomNoiseGate ? 'ON' : 'OFF'}
          </span>
        </button>

        {/* Enrollment & Test */}
        <div className="mt-3 rounded-xl border border-sky-400/20 bg-[#0A1324]/90 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-300">
              {hasExistingPin ? 'Browser Voiceprint' : 'Step 2: Record Browser Voiceprint (4s)'}
            </span>
            <span className="font-mono text-[10px] text-slate-400">
              {state.profile
                ? `Saved · ${state.profile.frameCount} frames`
                : 'Not enrolled yet'}
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={recording ? stopCapture : () => void handleEnroll()}
              disabled={testing || controlsProtected}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-40 ${
                recording
                  ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                  : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              }`}
            >
              <Mic className="h-3.5 w-3.5" />
              {recording ? 'Stop Recording' : state.profile ? 'Re-Enroll (4s)' : 'Record My Voice (4s)'}
            </button>
            <button
              type="button"
              onClick={() => void handleTestVoice()}
              disabled={!state.profile || recording || testing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/12 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/22 disabled:opacity-40 whitespace-nowrap"
            >
              {testing ? 'Testing...' : 'Test Match (2s)'}
            </button>
            {state.profile && !controlsProtected ? (
              <button
                type="button"
                onClick={handleClear}
                title="Clear saved voiceprint & PIN"
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/25 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-200 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          {(recording || testing) && (
            <div className="mt-3 space-y-1.5">
              <div className="flex justify-between font-mono text-[9.5px] text-slate-400">
                <span>{recording ? 'Recording voiceprint...' : 'Matching live mic...'}</span>
                <span>{progress}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400 transition-all duration-100"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900">
                <div
                  className="h-full bg-sky-400 transition-all duration-75"
                  style={{ width: `${Math.round(liveRms * 100)}%` }}
                />
              </div>
            </div>
          )}

          {statusMsg ? (
            <p className="mt-2.5 text-[11px] text-sky-200/90 leading-relaxed">{statusMsg}</p>
          ) : null}

          {/* Sensitivity Slider */}
          <div className="mt-3 border-t border-sky-400/10 pt-3">
            <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-300">
              <span>Match Sensitivity</span>
              <div className="flex items-center gap-2">
                <span>{Math.round(state.threshold * 100)}%</span>
                {Math.abs(state.threshold - VOICE_LOCK_DEFAULT_THRESHOLD) > 0.01 && !controlsProtected ? (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateState({ ...state, threshold: VOICE_LOCK_DEFAULT_THRESHOLD })
                    }
                    className="rounded border border-sky-400/30 px-1.5 py-0.5 text-[9px] text-sky-300 hover:bg-sky-500/15"
                  >
                    Reset 62%
                  </button>
                ) : null}
              </div>
            </div>
            <input
              type="range"
              min={0.45}
              max={0.88}
              step={0.02}
              disabled={controlsProtected}
              value={state.threshold}
              onChange={(e) =>
                onUpdateState({ ...state, threshold: Number(e.target.value) })
              }
              className="mt-1.5 w-full accent-sky-400 disabled:opacity-40"
            />
            <div className="flex justify-between text-[9.5px] font-mono text-slate-500">
              <span>Relaxed (45%)</span>
              <span>Balanced (62%)</span>
              <span>Strict (88%)</span>
            </div>
            {state.profile && (!state.profile.subVectors || state.profile.subVectors.length === 0) ? (
              <p className="mt-2 rounded-lg border border-amber-400/25 bg-amber-500/10 px-2.5 py-1.5 text-[10.5px] text-amber-200">
                পুরনো ভয়েসপ্রিন্ট পাওয়া গেছে — ভালো রেজাল্টের জন্য একবার <strong>Re-Enroll (4s)</strong> দিন।
              </p>
            ) : null}
          </div>
        </div>

        {/* Voice Commands Cheat Sheet */}
        <div className="mt-3 rounded-xl border border-sky-400/18 bg-[#0A1324]/70 p-3 text-[11px] text-slate-300 space-y-1">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-300">
            Voice Commands (Hands-Free)
          </p>
          <p>
            <span className="text-amber-200 font-semibold">Allow others:</span>{' '}
            &ldquo;অন্য ভয়েস অ্যালাও করো&rdquo; / &ldquo;গেস্ট মোড অন&rdquo; / &ldquo;Allow other voices&rdquo;
          </p>
          <p>
            <span className="text-emerald-200 font-semibold">Lock back:</span>{' '}
            &ldquo;শুধু আমার ভয়েস&rdquo; / &ldquo;ভয়েস লক করো&rdquo; / &ldquo;Owner only&rdquo;
          </p>
        </div>

        {/* Optional PC Neural Engine */}
        <div className="mt-3 rounded-xl border border-emerald-400/20 bg-emerald-500/5 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
              PC Neural Engine (Resemblyzer · Optional)
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                neuralStatus?.neuralAvailable
                  ? 'bg-emerald-500/20 text-emerald-200'
                  : 'bg-slate-700/60 text-slate-300'
              }`}
            >
              {!pcOnline
                ? 'PC Offline'
                : neuralStatus?.neuralAvailable
                  ? neuralStatus.hasProfile
                    ? 'Active + Enrolled'
                    : 'Installed'
                  : 'Not Installed'}
            </span>
          </div>
          <p className="mt-1.5 text-[10.5px] text-slate-400 leading-relaxed">
            High-accuracy 256-dim neural speaker verification running locally on your Home/Office PC (voiceprint stays on your PC only).
          </p>
          <div className="mt-2 flex items-center gap-2 rounded-lg border border-sky-400/20 bg-[#060D1A] px-2.5 py-1.5">
            <code className="flex-1 truncate font-mono text-[10.5px] text-sky-200">
              {NEURAL_PIP_CMD}
            </code>
            <button
              type="button"
              onClick={handleCopyCmd}
              className="inline-flex items-center gap-1 rounded border border-sky-400/25 px-2 py-0.5 font-mono text-[9.5px] text-sky-200 hover:bg-sky-500/15"
            >
              {copiedCmd ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
              {copiedCmd ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
