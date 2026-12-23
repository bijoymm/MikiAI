import { KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  COMMAND_PIN_MAX_LENGTH,
  COMMAND_PIN_MIN_LENGTH,
  validatePinFormat,
} from '../services/commandPin';

interface CommandPinModalProps {
  open: boolean;
  mode: 'setup' | 'unlock' | 'change';
  actionLabel?: string;
  onClose: () => void;
  onSubmitSetup: (pin: string) => Promise<{ ok: boolean; error?: string }>;
  onSubmitUnlock: (pin: string) => Promise<boolean>;
  onSubmitChange?: (currentPin: string, nextPin: string) => Promise<{ ok: boolean; error?: string }>;
}

export function CommandPinModal({
  open,
  mode,
  actionLabel,
  onClose,
  onSubmitSetup,
  onSubmitUnlock,
  onSubmitChange,
}: CommandPinModalProps) {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setPin('');
      setConfirmPin('');
      setCurrentPin('');
      setError(null);
      setBusy(false);
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open, mode]);

  if (!open) return null;

  const handleDigits = (raw: string) => raw.replace(/\D/g, '').slice(0, COMMAND_PIN_MAX_LENGTH);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'unlock') {
      const fmt = validatePinFormat(pin);
      if (!fmt.ok) {
        setError(fmt.error || 'সঠিক PIN দিন।');
        return;
      }
      setBusy(true);
      try {
        const ok = await onSubmitUnlock(pin);
        if (!ok) {
          setError('ভুল PIN! আবার চেষ্টা করুন।');
          setPin('');
        }
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === 'setup') {
      const fmt = validatePinFormat(pin);
      if (!fmt.ok) {
        setError(fmt.error || '৪–৮ সংখ্যার PIN দিন।');
        return;
      }
      if (pin !== confirmPin) {
        setError('দুটি PIN মেলেনি। আবার মিলিয়ে লিখুন।');
        return;
      }
      setBusy(true);
      try {
        const res = await onSubmitSetup(pin);
        if (!res.ok) setError(res.error || 'PIN সেভ করা যায়নি।');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === 'change' && onSubmitChange) {
      const fmt = validatePinFormat(pin);
      if (!fmt.ok) {
        setError(fmt.error || 'নতুন ৪–৮ সংখ্যার PIN দিন।');
        return;
      }
      if (pin !== confirmPin) {
        setError('নতুন PIN দুটি মেলেনি।');
        return;
      }
      setBusy(true);
      try {
        const res = await onSubmitChange(currentPin, pin);
        if (!res.ok) setError(res.error || 'PIN পরিবর্তন করা যায়নি।');
      } finally {
        setBusy(false);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command PIN Protection"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#020617]/80 p-4 backdrop-blur-md"
    >
      <div className="relative w-full max-w-sm rounded-2xl border border-sky-400/30 bg-[#0A1324]/98 p-6 shadow-[0_24px_64px_-20px_rgba(2,6,23,0.95)]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close PIN dialog"
          className="absolute top-3.5 right-3.5 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800/80 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-sky-400/40 bg-sky-500/12 text-sky-300 shadow-[0_0_24px_rgba(56,189,248,0.22)]">
            {mode === 'setup' ? <ShieldCheck className="h-6 w-6" /> : mode === 'change' ? <KeyRound className="h-6 w-6" /> : <Lock className="h-6 w-6" />}
          </div>
          <h2 className="mt-3 text-base font-semibold text-slate-50">
            {mode === 'setup'
              ? 'MIKI Command PIN সেট করুন'
              : mode === 'change'
                ? 'Command PIN পরিবর্তন করুন'
                : 'কমান্ড দিতে PIN দিন'}
          </h2>
          <p className="mt-1 text-xs text-slate-400 leading-relaxed">
            {mode === 'setup'
              ? `প্রথমবার ${COMMAND_PIN_MIN_LENGTH}–${COMMAND_PIN_MAX_LENGTH} সংখ্যার একটি গোপন PIN দিন। এরপর PIN ছাড়া কেউ MIKI-কে কমান্ড দিতে পারবে না।`
              : mode === 'change'
                ? 'আগের PIN দিয়ে নতুন PIN সেট করুন।'
                : actionLabel
                  ? `"${actionLabel}" চালু করতে আপনার Command PIN দিন।`
                  : 'MIKI-কে যেকোনো ভয়েস বা টেক্সট কমান্ড দিতে PIN আনলক করুন।'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          {mode === 'change' ? (
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Current PIN</label>
              <input
                ref={inputRef}
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={currentPin}
                onChange={(e) => setCurrentPin(handleDigits(e.target.value))}
                placeholder="••••"
                className="w-full rounded-xl border border-sky-400/25 bg-[#060D1A] px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.45em] text-slate-100 placeholder:tracking-widest placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
              />
            </div>
          ) : null}

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              {mode === 'unlock' ? 'Enter PIN' : 'New PIN (4–8 digits)'}
            </label>
            <input
              ref={mode === 'change' ? undefined : inputRef}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={pin}
              onChange={(e) => setPin(handleDigits(e.target.value))}
              placeholder="••••"
              className="w-full rounded-xl border border-sky-400/25 bg-[#060D1A] px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.45em] text-slate-100 placeholder:tracking-widest placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
            />
          </div>

          {mode === 'setup' || mode === 'change' ? (
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Confirm PIN</label>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={confirmPin}
                onChange={(e) => setConfirmPin(handleDigits(e.target.value))}
                placeholder="••••"
                className="w-full rounded-xl border border-sky-400/25 bg-[#060D1A] px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.45em] text-slate-100 placeholder:tracking-widest placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
              />
            </div>
          ) : null}

          {error ? (
            <div className="rounded-lg border border-rose-400/35 bg-rose-500/12 px-3 py-2 text-center text-xs text-rose-200">
              {error}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl border border-sky-400/50 bg-sky-500/25 py-2.5 text-sm font-semibold text-sky-100 hover:bg-sky-500/35 disabled:opacity-50 transition-colors"
          >
            {busy
              ? 'যাচাই হচ্ছে...'
              : mode === 'setup'
                ? 'PIN সেট করে কমান্ড চালু করুন'
                : mode === 'change'
                  ? 'PIN আপডেট করুন'
                  : 'আনলক করুন'}
          </button>

          <p className="text-center text-[10.5px] text-slate-500">
            PIN কখনো সাধারণ টেক্সট হিসেবে সেভ হয় না (salted SHA-256 hash)।
          </p>
        </form>
      </div>
    </div>
  );
}
