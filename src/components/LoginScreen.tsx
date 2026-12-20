import {
  Activity,
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Enter a valid operator email address.');
      return;
    }

    if (!password) {
      setError('Enter your operator password.');
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      setError(
        'Supabase Auth is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment variables.'
      );
      return;
    }

    setLoading(true);
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (authError) {
        setError(authError.message || 'Invalid email or password.');
      } else {
        setPassword('');
      }
    } catch {
      setError('Unable to reach the authentication service. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full miki-grid-bg text-slate-100 flex items-center justify-center p-4 relative overflow-hidden">
      {/* Subtle ambient cyber glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[540px] w-[540px] rounded-full bg-sky-500/10 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 right-1/4 h-[320px] w-[320px] rounded-full bg-emerald-500/8 blur-[100px]"
      />

      <div className="relative w-full max-w-md miki-panel rounded-2xl border border-sky-400/25 p-7 sm:p-8 shadow-[0_24px_80px_rgba(2,8,23,0.85)]">
        {/* Top Brand Emblem */}
        <div className="flex flex-col items-center text-center mb-7">
          <div className="relative mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-400/45 bg-sky-400/12 shadow-[0_0_28px_rgba(56,189,248,0.28)]">
            <Activity className="h-7 w-7 text-sky-300" />
            <span className="absolute -right-1 -top-1 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-400 border border-[#060D1A]" />
            </span>
          </div>

          <h1 className="text-xl sm:text-2xl font-bold tracking-[0.14em] text-slate-50">
            MIKI COMMAND CENTER
          </h1>
          <p className="mt-1.5 text-xs font-mono tracking-wider text-sky-300/85">
            Operator Authentication Required
          </p>
        </div>

        {/* Unconfigured Environment Notice */}
        {!isSupabaseConfigured ? (
          <div
            role="status"
            className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-300" />
            <span>
              Configure <span className="font-mono text-amber-100">VITE_SUPABASE_URL</span> and{' '}
              <span className="font-mono text-amber-100">VITE_SUPABASE_ANON_KEY</span> to enable
              live Supabase authentication.
            </span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {/* Email Field */}
          <div>
            <label
              htmlFor="miki-auth-email"
              className="block text-[11px] font-mono uppercase tracking-wider text-slate-300 mb-1.5"
            >
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-sky-400/70" />
              <input
                id="miki-auth-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                disabled={loading}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@domain.com"
                className="w-full rounded-xl border border-sky-400/25 bg-[#060D1A]/75 py-2.5 pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-500 transition-colors focus:border-sky-400/70 focus:outline-none focus:ring-2 focus:ring-sky-400/20 disabled:opacity-60"
              />
            </div>
          </div>

          {/* Password Field */}
          <div>
            <label
              htmlFor="miki-auth-password"
              className="block text-[11px] font-mono uppercase tracking-wider text-slate-300 mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-sky-400/70" />
              <input
                id="miki-auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                disabled={loading}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full rounded-xl border border-sky-400/25 bg-[#060D1A]/75 py-2.5 pl-10 pr-10 text-sm text-slate-100 placeholder:text-slate-500 transition-colors focus:border-sky-400/70 focus:outline-none focus:ring-2 focus:ring-sky-400/20 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-sky-300 transition-colors"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Error Alert */}
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
              <span className="leading-snug">{error}</span>
            </div>
          ) : null}

          {/* Sign In Button */}
          <button
            type="submit"
            disabled={loading}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-sky-300/45 bg-sky-400/20 py-2.5 px-4 text-sm font-semibold tracking-wide text-sky-100 shadow-[0_0_24px_rgba(56,189,248,0.22)] transition-all hover:bg-sky-400/30 hover:border-sky-300/70 hover:shadow-[0_0_30px_rgba(56,189,248,0.34)] focus:outline-none focus:ring-2 focus:ring-sky-400/40 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Signing in...</span>
              </>
            ) : (
              <span>Sign In</span>
            )}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-center gap-1.5 border-t border-sky-400/15 pt-4 text-[11px] font-mono text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400/80" />
          <span>Protected Session · Supabase Auth</span>
        </div>
      </div>
    </div>
  );
}
