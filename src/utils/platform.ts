/**
 * MIKI Hybrid Platform Detector
 * -----------------------------
 * Safely detects whether the app is running inside Electron (.exe),
 * Capacitor (.apk), or a standard web browser. Safe to import in Node tests.
 */

export type MikiPlatform = 'desktop-electron' | 'mobile-capacitor' | 'web-browser';

interface GlobalWithPlatform {
  mikiDesktop?: { isElectron?: boolean };
  Capacitor?: { isNativePlatform?: () => boolean };
  process?: { versions?: { electron?: string } };
  navigator?: { userAgent?: string };
}

export function detectMikiPlatform(target?: GlobalWithPlatform): MikiPlatform {
  const g = (target ?? (typeof window !== 'undefined' ? window : undefined)) as
    | GlobalWithPlatform
    | undefined;

  if (!g) return 'web-browser';

  if (
    g.mikiDesktop?.isElectron === true ||
    Boolean(g.process?.versions?.electron) ||
    (typeof g.navigator?.userAgent === 'string' && /electron/i.test(g.navigator.userAgent))
  ) {
    return 'desktop-electron';
  }

  if (
    typeof g.Capacitor?.isNativePlatform === 'function' &&
    g.Capacitor.isNativePlatform()
  ) {
    return 'mobile-capacitor';
  }

  return 'web-browser';
}

export function getPlatformLabel(platform: MikiPlatform): string {
  switch (platform) {
    case 'desktop-electron':
      return 'Windows Desktop (.exe)';
    case 'mobile-capacitor':
      return 'Android App (.apk)';
    default:
      return 'Web Browser';
  }
}

export function hasElectronIpc(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as unknown as GlobalWithPlatform).mikiDesktop?.isElectron);
}
