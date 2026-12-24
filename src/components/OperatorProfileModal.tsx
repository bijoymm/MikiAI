import { Camera, Check, Lock, RotateCcw, Unlock, User, X } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { sanitizeAvatarUrl, type SyncState } from '../services/supabaseStore';
import type { OperatorProfile } from '../types/miki';

interface OperatorProfileModalProps {
  open: boolean;
  profile: OperatorProfile;
  defaultAvatarUrl: string;
  userEmail?: string | null;
  syncState: SyncState;
  pinLockEnabled?: boolean;
  onTogglePinLock?: (enabled: boolean) => void;
  onClose: () => void;
  onSave: (next: OperatorProfile) => void;
}

async function resizeImageToDataUrl(file: File, maxSize = 240): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function OperatorProfileModal({
  open,
  profile,
  defaultAvatarUrl,
  userEmail,
  syncState,
  pinLockEnabled = false,
  onTogglePinLock,
  onClose,
  onSave,
}: OperatorProfileModalProps) {
  const [nameDraft, setNameDraft] = useState(profile.displayName);
  const [avatarDraft, setAvatarDraft] = useState(profile.avatarUrl);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setNameDraft(profile.displayName);
      setAvatarDraft(profile.avatarUrl);
      setError(null);
    }
  }, [open, profile.avatarUrl, profile.displayName]);

  if (!open || typeof document === 'undefined') return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Select a valid PNG, JPG, or WebP image.');
      return;
    }
    try {
      const dataUrl = await resizeImageToDataUrl(file, 240);
      setAvatarDraft(dataUrl);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process image.');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = nameDraft.trim().slice(0, 48);
    if (!trimmedName) {
      setError('Display name cannot be empty.');
      return;
    }
    const safeAvatar = avatarDraft.trim() ? sanitizeAvatarUrl(avatarDraft) : defaultAvatarUrl;
    if (avatarDraft.trim() && !safeAvatar) {
      setError('Enter a valid https:// image URL or upload an image file.');
      return;
    }
    onSave({
      displayName: trimmedName,
      avatarUrl: safeAvatar || defaultAvatarUrl,
    });
    onClose();
  };

  const previewAvatar = sanitizeAvatarUrl(avatarDraft) || defaultAvatarUrl;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#020617]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="operator-profile-title"
    >
      <div className="miki-panel w-full max-w-md rounded-2xl border border-sky-400/35 p-5 shadow-[0_24px_80px_rgba(2,8,23,0.9)]">
        <div className="mb-4 flex items-center justify-between gap-2 border-b border-sky-400/15 pb-3">
          <div className="flex items-center gap-2">
            <User className="h-4 w-4 text-sky-300" />
            <h2 id="operator-profile-title" className="text-sm font-semibold text-slate-100">
              Operator Profile
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Operator Profile"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-sky-400/20 text-slate-300 hover:bg-slate-800 hover:text-sky-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Avatar Preview + Upload */}
          <div className="flex items-center gap-4">
            <img
              src={previewAvatar}
              alt="Operator avatar preview"
              referrerPolicy="no-referrer"
              className="h-16 w-16 rounded-2xl object-cover ring-2 ring-sky-400/40 bg-[#060D1A]"
            />
            <div className="space-y-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  void handleFileChange(e);
                }}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-100 hover:bg-sky-500/25 transition-colors"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Upload Image
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAvatarDraft(defaultAvatarUrl);
                    setError(null);
                  }}
                  title="Reset avatar to default"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-600/60 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>
              <p className="text-[10.5px] font-mono text-slate-400">
                {syncState === 'synced'
                  ? 'Saved to Supabase & browser'
                  : 'Saved locally (run SQL migration for cloud sync)'}
              </p>
            </div>
          </div>

          {/* Display Name */}
          <div>
            <label htmlFor="operator-display-name" className="mb-1 block text-xs font-medium text-slate-300">
              Operator Name
            </label>
            <input
              id="operator-display-name"
              type="text"
              maxLength={48}
              value={nameDraft}
              onChange={(e) => {
                setNameDraft(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Munna"
              className="w-full rounded-xl border border-sky-400/25 bg-[#060D1A]/85 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
            />
          </div>

          {/* Optional Image URL */}
          <div>
            <label htmlFor="operator-avatar-url" className="mb-1 block text-xs font-medium text-slate-300">
              Or Avatar Image URL (https://)
            </label>
            <input
              id="operator-avatar-url"
              type="text"
              value={avatarDraft.startsWith('data:image/') ? '' : avatarDraft}
              onChange={(e) => {
                setAvatarDraft(e.target.value);
                if (error) setError(null);
              }}
              placeholder={
                avatarDraft.startsWith('data:image/')
                  ? 'Using uploaded image'
                  : 'https://example.com/avatar.jpg'
              }
              className="w-full rounded-xl border border-sky-400/20 bg-[#060D1A]/85 px-3.5 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
            />
          </div>

          {userEmail ? (
            <div className="rounded-lg border border-sky-400/12 bg-[#060D1A]/60 px-3 py-1.5 font-mono text-[11px] text-slate-400">
              Account: {userEmail}
            </div>
          ) : null}

          {onTogglePinLock ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-400/20 bg-[#060D1A]/75 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                {pinLockEnabled ? (
                  <Lock className="h-4 w-4 shrink-0 text-amber-300" />
                ) : (
                  <Unlock className="h-4 w-4 shrink-0 text-emerald-300" />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-100">Command PIN Lock</div>
                  <div className="text-[10.5px] text-slate-400">
                    {pinLockEnabled
                      ? 'Enabled — PIN required before commands'
                      : 'Disabled — commands run immediately'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={pinLockEnabled}
                onClick={() => onTogglePinLock(!pinLockEnabled)}
                className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
                  pinLockEnabled
                    ? 'border-amber-400/60 bg-amber-400/30'
                    : 'border-slate-600 bg-slate-800'
                }`}
              >
                <span
                  className={`absolute top-0.5 h-4.5 w-4.5 rounded-full transition-transform ${
                    pinLockEnabled
                      ? 'translate-x-5 bg-amber-300'
                      : 'translate-x-0.5 bg-slate-400'
                  }`}
                />
              </button>
            </div>
          ) : null}

          {error ? <p className="text-xs text-amber-300">{error}</p> : null}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-sky-400/20 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400 px-4 py-2 text-xs font-semibold text-[#060D1A] hover:bg-sky-300 transition-colors"
            >
              <Check className="h-3.5 w-3.5" />
              Save Profile
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
