import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMikiBridgePythonScript,
  buildWindowsLauncherBat,
  mergePcBridgeUrls,
} from './pcRegistry';

test('mergePcBridgeUrls prioritizes manual override, then remote auto-registry, then defaults', () => {
  const defaults = { home: 'wss://default-home.example.com', office: '' };
  const remote = {
    home: 'wss://remote-home.trycloudflare.com',
    office: 'wss://remote-office.trycloudflare.com',
  };

  const mergedNoOverride = mergePcBridgeUrls(defaults, remote, {});
  assert.equal(mergedNoOverride.home, 'wss://remote-home.trycloudflare.com');
  assert.equal(mergedNoOverride.office, 'wss://remote-office.trycloudflare.com');

  const mergedWithOverride = mergePcBridgeUrls(defaults, remote, {
    home: 'wss://manual-home.example.com',
  });
  assert.equal(mergedWithOverride.home, 'wss://manual-home.example.com');
  assert.equal(mergedWithOverride.office, 'wss://remote-office.trycloudflare.com');

  const mergedFallbackDefault = mergePcBridgeUrls(defaults, {}, {});
  assert.equal(mergedFallbackDefault.home, 'wss://default-home.example.com');
  assert.equal(mergedFallbackDefault.office, '');
});

test('generates Windows launchers and Browser Use Python bridge scripts for Home & Office PC', () => {
  const homeBat = buildWindowsLauncherBat('home');
  const officeBat = buildWindowsLauncherBat('office');
  const py = buildMikiBridgePythonScript();

  assert.ok(homeBat.includes('--device home'));
  assert.ok(homeBat.includes('/register-pc'));
  assert.ok(officeBat.includes('--device office'));
  assert.ok(py.includes('browser_use'));
  assert.ok(py.includes('collect_telemetry'));
  assert.ok(py.includes('handle_command'));
});
