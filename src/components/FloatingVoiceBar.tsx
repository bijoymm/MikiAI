import { AvatarButton } from './MikiAvatar';
import { Mic, Shield, ShieldCheck, Square, Users, VolumeX } from 'lucide-react';
import {
  type MikiVoiceGender,
  VOICE_NAME_BY_GENDER,
} from '../services/geminiLiveAudio';
import type { VoiceState } from '../types/miki';

interface FloatingVoiceBarProps {
  voiceState: VoiceState;
  lastTranscript: string;
  onToggleVoice: () => void;
  onStopSpeaking?: () => void;
  voiceGender: MikiVoiceGender;
  onSelectVoiceGender: (gender: MikiVoiceGender) => void;
  isMutedByVoice?: boolean;
  voiceLockStatus?: 'off' | 'locked' | 'guest';
  onOpenVoiceLock?: () => void;
}

export function FloatingVoiceBar({
  voiceState,
  lastTranscript,
  onToggleVoice,
  onStopSpeaking,
  voiceGender,
  onSelectVoiceGender,
  isMutedByVoice = false,
  voiceLockStatus = 'off',
  onOpenVoiceLock,
}: FloatingVoiceBarProps) {
  const isActive = voiceState !== 'idle';

  const statusText = !isActive
    ? 'Ready for live voice'
    : isMutedByVoice
    ? "MUTED (Say 'Miki speak')"
    : voiceState === 'listening'
    ? 'LISTENING'
    : voiceState === 'thinking'
    ? 'Connecting Gemini 4 Live...'
    : `Speaking (${VOICE_NAME_BY_GENDER[voiceGender]})...`;

  return (
    <footer
      aria-label="Voice command dock"
      className="hidden lg:flex shrink-0 items-center justify-center border-t border-sky-400/20 bg-[#0A1324]/92 px-6 py-2 backdrop-blur-xl"
    >
      <div className="flex items-center gap-4 rounded-full border border-sky-400/35 bg-[#060D1A]/85 py-1.5 pl-1.5 pr-4 shadow-[0_8px_24px_-8px_rgba(2,6,23,0.85),0_0_18px_rgba(56,189,248,0.14)]">
        <AvatarButton/>
        <button
          type="button"
          onClick={onToggleVoice}
          aria-pressed={isActive}
          className={`flex items-center gap-2 rounded-full px-5 py-2 text-xs font-bold tracking-[0.08em] transition-all duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
            isActive
              ? 'bg-emerald-400 text-[#06131D] shadow-[0_0_20px_rgba(16,185,129,0.45)] hover:bg-emerald-300'
              : 'bg-sky-400 text-[#060D1A] shadow-[0_0_20px_rgba(56,189,248,0.4)] hover:bg-sky-300'
          }`}
        >
          {isActive ? (
            <Square className="h-3.5 w-3.5 fill-current" />
          ) : (
            <Mic className="h-4 w-4" />
          )}
          {isActive ? 'STOP SESSION' : 'TALK TO MIKI'}
        </button>

        {voiceState === 'speaking' && !isMutedByVoice && onStopSpeaking ? (
          <button
            type="button"
            onClick={onStopSpeaking}
            title="Interrupt MIKI mid-sentence"
            className="flex items-center gap-1.5 rounded-full border border-rose-400/50 bg-rose-500/20 px-3.5 py-1.5 text-[11px] font-bold tracking-[0.04em] text-rose-100 hover:bg-rose-500/35 transition-colors whitespace-nowrap shrink-0"
          >
            <VolumeX className="h-3.5 w-3.5" />
            STOP
          </button>
        ) : null}

        <div className="min-w-[180px] max-w-[380px]">
          <div className="flex items-center gap-2">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isActive && isMutedByVoice
                  ? 'bg-amber-400'
                  : voiceState === 'speaking'
                  ? 'bg-emerald-400'
                  : isActive
                  ? 'bg-sky-300'
                  : 'bg-slate-500'
              }`}
            />
            <span
              className={`text-xs font-semibold whitespace-nowrap ${
                isActive && isMutedByVoice
                  ? 'text-amber-200'
                  : voiceState === 'listening' && isActive
                  ? 'text-sky-200'
                  : 'text-slate-100'
              }`}
            >
              {statusText}
            </span>
          </div>
          {isActive && lastTranscript ? (
            <p className="mt-0.5 truncate text-[11px] text-sky-200/80">
              {lastTranscript}
            </p>
          ) : null}
        </div>

        {/* Compact Male | Female Gemini Live voice selector */}
        <div
          role="group"
          aria-label="Select MIKI voice"
          className="inline-flex items-center rounded-full border border-sky-400/25 bg-[#0A1324]/90 p-0.5 shrink-0"
        >
          {(['female', 'male'] as MikiVoiceGender[]).map((gender) => {
            const selected = voiceGender === gender;
            return (
              <button
                key={gender}
                type="button"
                onClick={() => onSelectVoiceGender(gender)}
                aria-pressed={selected}
                title={`Voice: ${VOICE_NAME_BY_GENDER[gender]}`}
                className={`rounded-full px-2.5 py-1 font-mono text-[10px] font-semibold leading-none capitalize transition-all whitespace-nowrap ${
                  selected
                    ? 'border border-sky-400/45 bg-sky-400/20 text-sky-200 shadow-[0_0_10px_rgba(56,189,248,0.18)]'
                    : 'border border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {gender}
              </button>
            );
          })}
        </div>

        {onOpenVoiceLock ? (
          <button
            type="button"
            onClick={onOpenVoiceLock}
            title={
              voiceLockStatus === 'locked'
                ? 'Owner Voice Lock ON (only your voice accepted)'
                : voiceLockStatus === 'guest'
                  ? 'Guest Mode ON (accepting other voices)'
                  : 'Configure Owner Voice Lock'
            }
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
              voiceLockStatus === 'locked'
                ? 'border-emerald-400/45 bg-emerald-500/18 text-emerald-200 hover:bg-emerald-500/28'
                : voiceLockStatus === 'guest'
                  ? 'border-amber-400/45 bg-amber-500/18 text-amber-200 hover:bg-amber-500/28'
                  : 'border-sky-400/25 bg-[#0A1324]/90 text-slate-400 hover:text-sky-200 hover:border-sky-400/45'
            }`}
          >
            {voiceLockStatus === 'locked' ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : voiceLockStatus === 'guest' ? (
              <Users className="h-3.5 w-3.5" />
            ) : (
              <Shield className="h-3.5 w-3.5" />
            )}
            <span>
              {voiceLockStatus === 'locked'
                ? 'Locked'
                : voiceLockStatus === 'guest'
                  ? 'Guest'
                  : 'Voice'}
            </span>
          </button>
        ) : null}
      </div>
    </footer>
  );
}
