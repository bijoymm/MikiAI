import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { detectMikiPlatform, getPlatformLabel } from './platform';

describe('platform', () => {
  it('detects desktop-electron when mikiDesktop bridge or Electron UA is present', () => {
    assert.equal(detectMikiPlatform({ mikiDesktop: { isElectron: true } }), 'desktop-electron');
    assert.equal(
      detectMikiPlatform({ navigator: { userAgent: 'Mozilla/5.0 Electron/35.0' } }),
      'desktop-electron'
    );
    assert.equal(getPlatformLabel('desktop-electron'), 'Windows Desktop (.exe)');
  });

  it('detects mobile-capacitor when Capacitor native platform reports true', () => {
    assert.equal(
      detectMikiPlatform({ Capacitor: { isNativePlatform: () => true } }),
      'mobile-capacitor'
    );
    assert.equal(getPlatformLabel('mobile-capacitor'), 'Android App (.apk)');
  });

  it('defaults to web-browser cleanly when no native wrapper is present', () => {
    assert.equal(detectMikiPlatform({}), 'web-browser');
    assert.equal(getPlatformLabel('web-browser'), 'Web Browser');
  });
});
