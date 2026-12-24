import { Bell, FolderDown, Lock, LockOpen, LogIn, LogOut, Menu, RefreshCw, Search, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { IntelligenceLog, NavSection, OperatorProfile, SearchResultItem } from '../types/miki';
import { formatShortTime, OPERATOR_AVATAR_URL } from '../utils/mikiLogic';

interface TopHeaderProps {
  activeSectionLabel: string;
  systemHealth: number;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  searchResults: SearchResultItem[];
  onSelectSearchResult: (section: NavSection) => void;
  logs: IntelligenceLog[];
  onMarkAllNotificationsRead: () => void;
  onOpenMobileMenu: () => void;
  userEmail?: string | null;
  onLogin?: () => void;
  onLogout?: () => void;
  operatorProfile?: OperatorProfile;
  onOpenProfile?: () => void;
  onOpenDownloads?: () => void;
  downloadCount?: number;
  onOpenAuditTrail?: () => void;
  auditCount?: number;
  onOpenUpdates?: () => void;
  hasAvailableUpdate?: boolean;
  mandatoryUpdate?: boolean;
  commandPinUnlocked?: boolean;
  onClickCommandPin?: () => void;
}

export function TopHeader({
  activeSectionLabel,
  systemHealth,
  searchQuery,
  onSearchChange,
  searchResults,
  onSelectSearchResult,
  logs,
  onMarkAllNotificationsRead,
  onOpenMobileMenu,
  userEmail,
  onLogin,
  onLogout,
  operatorProfile,
  onOpenProfile,
  onOpenDownloads,
  downloadCount = 0,
  onOpenAuditTrail,
  auditCount = 0,
  onOpenUpdates,
  hasAvailableUpdate = false,
  mandatoryUpdate = false,
  commandPinUnlocked = false,
  onClickCommandPin,
}: TopHeaderProps) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  const unreadCount = logs.filter((l) => !l.read).length;
  const displayName = operatorProfile?.displayName || 'Operator';
  const avatarSrc = operatorProfile?.avatarUrl || OPERATOR_AVATAR_URL;
  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarSrc]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const formattedDate = now.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const statusLabel = systemHealth >= 75 ? 'OPTIMAL' : 'ELEVATED';

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-sky-400/20 bg-[#0A1324]/90 px-4 py-2.5 backdrop-blur-xl lg:px-5">
      {/* Left: Mobile Menu + Status Pill + View Title */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-400/25 bg-[#0F1B2E] text-sky-300 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2.5 min-w-0">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-3 py-1 whitespace-nowrap shrink-0">
            <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.85)]" />
            <span className="font-mono text-[11px] font-semibold tracking-wider text-emerald-300">
              {statusLabel}
            </span>
          </div>
          <span className="hidden sm:inline text-sm font-medium text-slate-300 truncate">
            {activeSectionLabel}
          </span>
        </div>
      </div>

      {/* Center: Live Clock & Date */}
      <div className="hidden xl:flex items-center gap-3 rounded-xl border border-sky-400/15 bg-[#0F1B2E]/70 px-4 py-1.5 whitespace-nowrap shrink-0">
        <span className="font-mono text-sm font-semibold tabular-nums text-sky-200">
          {formatShortTime(now)}
        </span>
        <span className="text-slate-600" aria-hidden="true">
          |
        </span>
        <span className="text-xs font-medium text-slate-300">{formattedDate}</span>
      </div>

      {/* Right: Search, Notification Bell, Operator Profile */}
      <div className="flex items-center gap-2.5 shrink-0">
        {/* Global Search */}
        <div ref={searchRef} className="relative hidden md:block">
          <label htmlFor="miki-global-search" className="sr-only">
            Global search
          </label>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            id="miki-global-search"
            type="text"
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              onSearchChange(e.target.value);
              setSearchOpen(true);
            }}
            placeholder="Search agents, tasks, memory..."
            className="w-56 xl:w-72 rounded-xl border border-sky-400/20 bg-[#0F1B2E]/85 py-2 pl-9 pr-8 text-xs text-slate-100 placeholder:text-slate-400 transition-colors focus:border-sky-400/60 focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onSearchChange('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}

          {searchOpen && searchQuery.trim().length > 0 ? (
            <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-sky-400/30 bg-[#0F1B2E] p-2 shadow-2xl">
              {searchResults.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-slate-400">
                  No matching items for "{searchQuery}".
                </div>
              ) : (
                <ul className="space-y-1">
                  {searchResults.map((res) => (
                    <li key={res.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSearchResult(res.section);
                          setSearchOpen(false);
                        }}
                        className="flex w-full items-start justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors hover:bg-sky-400/12"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-100 truncate">
                            {res.title}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {res.subtitle}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-sky-300">
                          {res.sectionLabel}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>

        {/* Generated Files Downloads Button */}
        {onOpenDownloads ? (
          <button
            type="button"
            onClick={onOpenDownloads}
            aria-label={`Open Generated Files (${downloadCount})`}
            title="Generated Files & Downloads"
            className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/20 bg-[#0F1B2E]/85 text-slate-200 transition-colors hover:border-sky-400/50 hover:text-sky-200"
          >
            <FolderDown className="h-4 w-4" />
            {downloadCount > 0 ? (
              <span className="absolute -right-1 -top-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-emerald-400 px-1 font-mono text-[10px] font-bold text-[#060D1A]">
                {downloadCount}
              </span>
            ) : null}
          </button>
        ) : null}

        {/* Action Audit Trail Button */}
        {onOpenAuditTrail ? (
          <button
            type="button"
            onClick={onOpenAuditTrail}
            aria-label={`Open Action Audit Trail (${auditCount})`}
            title="Action Audit Trail"
            className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/20 bg-[#0F1B2E]/85 text-slate-200 transition-colors hover:border-sky-400/50 hover:text-sky-200"
          >
            <ShieldCheck className="h-4 w-4" />
          </button>
        ) : null}

        {/* Command PIN Lock/Unlock Control */}
        {onClickCommandPin ? (
          <button
            type="button"
            onClick={onClickCommandPin}
            aria-label={commandPinUnlocked ? 'Commands unlocked — click to lock' : 'Commands locked — click to enter PIN'}
            title={commandPinUnlocked ? 'Commands Unlocked (Click to Lock)' : 'Commands Locked (Click to Enter PIN)'}
            className={`relative flex h-10 w-10 items-center justify-center rounded-xl border bg-[#0F1B2E]/85 transition-colors ${
              commandPinUnlocked
                ? 'border-emerald-400/45 text-emerald-300 hover:border-emerald-300'
                : 'border-amber-400/40 text-amber-300 hover:border-amber-300'
            }`}
          >
            {commandPinUnlocked ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
          </button>
        ) : null}

        {/* Universal Update Center Button */}
        {onOpenUpdates ? (
          <button
            type="button"
            onClick={onOpenUpdates}
            aria-label="Open Update Center"
            title={
              mandatoryUpdate
                ? 'Mandatory Update Available'
                : hasAvailableUpdate
                  ? 'Update Available'
                  : 'Software Updates'
            }
            className={`relative flex h-10 w-10 items-center justify-center rounded-xl border bg-[#0F1B2E]/85 transition-colors ${
              mandatoryUpdate
                ? 'border-amber-400/55 text-amber-200 hover:border-amber-300'
                : hasAvailableUpdate
                  ? 'border-emerald-400/45 text-emerald-200 hover:border-emerald-300'
                  : 'border-sky-400/20 text-slate-200 hover:border-sky-400/50 hover:text-sky-200'
            }`}
          >
            <RefreshCw className="h-4 w-4" />
            {hasAvailableUpdate ? (
              <span
                className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ${
                  mandatoryUpdate ? 'bg-amber-400' : 'bg-emerald-400'
                }`}
              />
            ) : null}
          </button>
        ) : null}

        {/* Notifications Bell */}
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((prev) => !prev)}
            aria-label={`Notifications (${unreadCount} unread)`}
            aria-expanded={notifOpen}
            className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/20 bg-[#0F1B2E]/85 text-slate-200 transition-colors hover:border-sky-400/50 hover:text-sky-200"
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 ? (
              <span className="absolute -right-1 -top-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-sky-400 px-1 font-mono text-[10px] font-bold text-[#060D1A]">
                {unreadCount}
              </span>
            ) : null}
          </button>

          {notifOpen ? (
            <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-sky-400/30 bg-[#0F1B2E] p-3 shadow-2xl">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-100">Notifications</span>
                <button
                  type="button"
                  onClick={onMarkAllNotificationsRead}
                  className="text-[11px] font-medium text-sky-300 hover:text-sky-200"
                >
                  Mark all read
                </button>
              </div>
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {logs.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-2.5 text-xs ${
                      item.read
                        ? 'border-slate-800 bg-slate-900/40 text-slate-400'
                        : 'border-sky-400/25 bg-sky-400/8 text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] mb-0.5">
                      <span className="font-semibold text-sky-300">{item.source}</span>
                      <span className="font-mono tabular-nums text-slate-400">{item.timestamp}</span>
                    </div>
                    <p className="leading-snug">{item.message}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Operator Profile Badge */}
        <div className="flex items-center rounded-xl border border-sky-400/20 bg-[#0F1B2E]/85 p-1 sm:py-1 sm:pl-1.5 sm:pr-1.5">
          <button
            type="button"
            onClick={() => (onOpenProfile ? onOpenProfile() : onSelectSearchResult('ai-core'))}
            aria-label="Edit Operator profile"
            title={`${displayName}${userEmail ? ` (${userEmail})` : ''} — click to edit`}
            className="flex items-center gap-2.5 rounded-lg pr-1 sm:pr-2.5 transition-colors hover:bg-sky-400/10"
          >
            {avatarFailed ? (
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-400/20 text-xs font-bold text-sky-200">
                {displayName.slice(0, 2).toUpperCase()}
              </div>
            ) : (
              <img
                src={avatarSrc}
                alt={`${displayName} avatar`}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="h-8 w-8 rounded-lg object-cover ring-1 ring-sky-400/35"
              />
            )}
            <div className="hidden sm:block text-left leading-tight">
              <div className="max-w-[120px] truncate text-xs font-semibold text-slate-100 whitespace-nowrap">
                {displayName}
              </div>
              <div className="max-w-[140px] truncate text-[10px] font-mono text-sky-300/80">
                {userEmail || 'Local Admin'}
              </div>
            </div>
          </button>

          {onLogin && (
            <button type="button" onClick={onLogin} title="Sign in to sync devices" aria-label="Sign in"
              className="flex items-center gap-1.5 px-2 py-1.5 text-xs text-sky-300 hover:text-sky-100">
              <LogIn className="h-4 w-4" /><span className="hidden sm:inline">Sign in</span>
            </button>
          )}
          {onLogout ? (
            <button
              type="button"
              onClick={onLogout}
              aria-label="Logout"
              className="ml-1 flex items-center gap-1.5 rounded-lg border-l border-sky-400/20 px-2 py-1.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-rose-500/15 hover:text-rose-200"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline whitespace-nowrap">Logout</span>
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
