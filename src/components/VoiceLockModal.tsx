import {
  Check,
  Copy,
  Mic,
  Shield,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  buildVoiceProfileFromFrames,
  scoreVoiceMatch,
  VOICE_LOCK_SAMPLE_RATE,
  type VoiceBridgeResult,
  type VoiceLockState,
  type VoiceProfile,
} from '../services/voiceLock';
import { bytesToBase64, downsampleFloat32, float32ToInt16Pcm } from '../services/geminiLiveAudio';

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
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!open) return;
    onCheckNeuralStatus?.();
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, [open, onCheckNeuralStatus]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const stopCapture = () => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    setRecording(false);
    setTesting(false);
    setLiveRms(0);
  };

  const captureMicSeconds = async (
    durationMs: number,
    onDone: (frames: Float32Array[], mergedPcm16Base64: string) => void
  ) => {
    stopCapture();
    setProgress(0);
    setStatusMsg('Speak normally in Bengali or English...');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
    } catch {
      setStatusMsg('Microphone permission denied.');
      setRecording(false);
      setTesting(false);
      return;
    }

    const AudioCtx =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      stream.getTracks().forEach((t) => t.stop());
      setStatusMsg('Web Audio API is unavailable in this browser.');
      return;
    }

    const ctx = new AudioCtx({ sampleRate: VOICE_LOCK_SAMPLE_RATE });
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const silent = ctx.createGain();
    silent.gain.value = 0;

    const frames: Float32Array[] = [];
    const startMs = Date.now();
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      processor.onaudioprocess = null;
      try {
        source.disconnect();
        processor.disconnect();
        silent.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => {});
      cleanupRef.current = null;

      // Merge Float32 frames into 16kHz PCM16 base64 for optional neural enrollment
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
      onDone(frames, base64);
    };

    processor.onaudioprocess = (ev) => {
      const ch = ev.inputBuffer.getChannelData(0);
      const resampled = downsampleFloat32(
        ch,
        ev.inputBuffer.sampleRate || ctx.sampleRate || VOICE_LOCK_SAMPLE_RATE,
        VOICE_LOCK_SAMPLE_RATE
      );
      frames.push(new Float32Array(resampled));

      let sumSq = 0;
      for (let i = 0; i < resampled.length; i++) sumSq += resampled[i] * resampled[i];
      setLiveRms(Math.min(1, Math.sqrt(sumSq / Math.max(1, resampled.length)) * 8));

      const elapsed = Date.now() - startMs;
      setProgress(Math.min(100, Math.round((elapsed / durationMs) * 100)));
      if (elapsed >= durationMs) {
        finish();
      }
    };

    source.connect(processor);
    processor.connect(silent);
    silent.connect(ctx.destination);
    cleanupRef.current = finish;
  };

  const handleEnroll = async () => {
    setRecording(true);
    await captureMicSeconds(4200, (frames, mergedPcm16Base64) => {
      setRecording(false);
      const profile: VoiceProfile | null = buildVoiceProfileFromFrames(
        frames,
        VOICE_LOCK_SAMPLE_RATE,
        'Boss'
      );
      if (!profile) {
        setStatusMsg('Not enough clear speech detected — speak closer to the mic and try again.');
        return;
      }
      onUpdateState({
        ...state,
        profile,
        enabled: true,
        guestMode: false,
      });
      setStatusMsg(
        `Saved browser voiceprint (${profile.frameCount} frames, ~${profile.avgPitchHz || '?'} Hz). Voice Lock is now ON!`
      );

      // If Home/Office PC bridge has Resemblyzer neural engine installed, enroll there too automatically!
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
    await captureMicSeconds(2200, (frames) => {
      setTesting(false);
      const scores: number[] = [];
      for (const f of frames) {
        const res = scoreVoiceMatch(state.profile!, f, VOICE_LOCK_SAMPLE_RATE);
        if (res.active) scores.push(res.score);
      }
      if (scores.length === 0) {
        setStatusMsg('No speech detected during test.');
        return;
      }
      const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
      const matched = avg >= state.threshold;
      setStatusMsg(
        matched
          ? `MATCHED (${Math.round(avg * 100)}% vs ${Math.round(state.threshold * 100)}% threshold) — MIKI accepts this voice.`
          : `BLOCKED (${Math.round(avg * 100)}% vs ${Math.round(state.threshold * 100)}% threshold) — MIKI ignores this voice.`
      );
    });
  };

  const handleClear = () => {
    stopCapture();
    onUpdateState({
      ...state,
      profile: null,
      enabled: false,
      guestMode: false,
    });
    void onClearNeuralPc?.();
    setStatusMsg('Voiceprint cleared. MIKI accepts any voice until re-enrolled.');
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
                Owner Voice Lock &amp; Guest Mode
              </h2>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              শুধু আপনার ভয়েসেই MIKI কমান্ড নেবে যতক্ষণ না আপনি অন্য ভয়েস অ্যালাও করেন।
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

        {/* Mode Toggles */}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={!state.profile}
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
            onClick={() => onUpdateState({ ...state, guestMode: !state.guestMode })}
            className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors ${
              state.guestMode
                ? 'border-amber-400/50 bg-amber-500/18 text-amber-200'
                : 'border-sky-400/20 bg-[#0A1324] text-slate-300 hover:border-amber-400/40'
            }`}
          >
            <Users className="h-4 w-4" />
            {state.guestMode ? 'Guest Mode: ON' : 'Allow Other Voices'}
          </button>
        </div>

        {/* Enrollment & Test */}
        <div className="mt-4 rounded-xl border border-sky-400/20 bg-[#0A1324]/90 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-300">
              1. Browser Voiceprint (Free · Instant)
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
              disabled={testing}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                recording
                  ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                  : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              }`}
            >
              <Mic className="h-3.5 w-3.5" />
              {recording ? 'Recording...' : state.profile ? 'Re-Enroll (4s)' : 'Record My Voice (4s)'}
            </button>
            <button
              type="button"
              onClick={() => void handleTestVoice()}
              disabled={!state.profile || recording || testing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/12 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/22 disabled:opacity-40 whitespace-nowrap"
            >
              {testing ? 'Testing...' : 'Test Match (2s)'}
            </button>
            {state.profile ? (
              <button
                type="button"
                onClick={handleClear}
                title="Clear saved voiceprint"
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/25 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-200 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          {(recording || testing) && (
            <div className="mt-3 space-y-1.5">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400 transition-all duration-100"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-slate-900">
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
              <span>{Math.round(state.threshold * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.6}
              max={0.92}
              step={0.02}
              value={state.threshold}
              onChange={(e) =>
                onUpdateState({ ...state, threshold: Number(e.target.value) })
              }
              className="mt-1.5 w-full accent-sky-400"
            />
            <div className="flex justify-between text-[9.5px] font-mono text-slate-500">
              <span>Relaxed (60%)</span>
              <span>Balanced (78%)</span>
              <span>Strict (92%)</span>
            </div>
          </div>
        </div>

        {/* Voice Commands Cheat Sheet */}
        <div className="mt-3 rounded-xl border border-sky-400/18 bg-[#0A1324]/70 p-3 text-[11px] text-slate-300 space-y-1">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-300">
            2. Voice Commands (Hands-Free)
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
              3. PC Neural Engine (Resemblyzer · Optional)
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
