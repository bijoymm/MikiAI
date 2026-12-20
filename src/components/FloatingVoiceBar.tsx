import { Mic, Square } from 'lucide-react';
import type { VoiceState } from '../types/miki';

interface FloatingVoiceBarProps {
  voiceState: VoiceState;
  lastTranscript: string;
  onToggleVoice: () => void;
}

export function FloatingVoiceBar({
  voiceState,
  lastTranscript,
  onToggleVoice,
}: FloatingVoiceBarProps) {
  const isActive = voiceState !== 'idle';

  const statusText =
    voiceState === 'idle'
      ? 'Ready for voice command'
      : voiceState === 'listening'
      ? 'Listening to Operator...'
      : voiceState === 'thinking'
      ? 'Synthesizing response...'
      : 'Speaking live answer...';

  return (
    <footer
      aria-label="Voice command dock"
      className="hidden lg:flex shrink-0 items-center justify-center border-t border-sky-400/20 bg-[#0A1324]/92 px-6 py-2 backdrop-blur-xl"
    >
      <div className="flex items-center gap-4 rounded-full border border-sky-400/35 bg-[#060D1A]/85 py-1.5 pl-1.5 pr-5 shadow-[0_8px_24px_-8px_rgba(2,6,23,0.85),0_0_18px_rgba(56,189,248,0.14)]">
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

        <div className="min-w-[180px] max-w-[420px]">
          <div className="flex items-center gap-2">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                voiceState === 'speaking'
                  ? 'bg-emerald-400'
                  : isActive
                  ? 'bg-sky-300'
                  : 'bg-slate-500'
              }`}
            />
            <span className="text-xs font-semibold text-slate-100 whitespace-nowrap">
              {statusText}
            </span>
          </div>
          {isActive && lastTranscript ? (
            <p className="mt-0.5 truncate text-[11px] text-sky-200/80">
              {lastTranscript}
            </p>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
