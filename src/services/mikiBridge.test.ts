import test from 'node:test';
import assert from 'node:assert/strict';
import type { SystemTelemetry } from '../types/miki';
import {
  DEFAULT_MIKI_BRIDGE_URL,
  RECONNECT_INTERVAL_MS,
  getDefaultBridgeUrls,
  getEffectiveBridgeUrl,
  isValidWsUrl,
  normalizeWsUrl,
  parseTelemetryPayload,
  resolveBridgeUrl,
} from './mikiBridge';

const BASE_TELEMETRY: SystemTelemetry = {
  cpuPercent: 20,
  ramPercent: 40,
  ramUsedGb: 12.8,
  ramTotalGb: 32,
  diskPercent: 50,
  diskUsedGb: 250,
  diskTotalGb: 500,
  gpuName: 'RTX 4060',
  gpuTempC: 42,
  gpuUtilPercent: 10,
  networkMbps: 120,
};

test('uses Cloudflare tunnel URL as default for Home PC and empty default for Office PC', () => {
  assert.equal(
    DEFAULT_MIKI_BRIDGE_URL,
    'wss://kurt-mrna-automobile-potato.trycloudflare.com'
  );
  assert.equal(RECONNECT_INTERVAL_MS, 5000);
  const defaults = getDefaultBridgeUrls({});
  assert.equal(defaults.home, DEFAULT_MIKI_BRIDGE_URL);
  assert.equal(defaults.office, '');

  const fromEnv = getDefaultBridgeUrls({
    VITE_MIKI_HOME_BRIDGE_URL: 'wss://home-custom.example.com',
    VITE_MIKI_OFFICE_BRIDGE_URL: 'wss://office-custom.example.com',
  });
  assert.equal(fromEnv.home, 'wss://home-custom.example.com');
  assert.equal(fromEnv.office, 'wss://office-custom.example.com');
});

test('validates ws:// and wss:// URLs and applies localStorage overrides cleanly', () => {
  assert.equal(isValidWsUrl('wss://example.com'), true);
  assert.equal(isValidWsUrl('ws://localhost:8765/ws'), true);
  assert.equal(isValidWsUrl('https://not-ws.example.com'), false);
  assert.equal(isValidWsUrl(''), false);
  assert.equal(normalizeWsUrl('  wss://office.example.com  '), 'wss://office.example.com');
  assert.equal(normalizeWsUrl('javascript:alert(1)'), '');
  assert.equal(resolveBridgeUrl(undefined), DEFAULT_MIKI_BRIDGE_URL);
  assert.equal(resolveBridgeUrl('https://invalid-scheme.example.com'), DEFAULT_MIKI_BRIDGE_URL);

  const defaults = { home: DEFAULT_MIKI_BRIDGE_URL, office: '' };
  assert.equal(getEffectiveBridgeUrl('home', {}, defaults), DEFAULT_MIKI_BRIDGE_URL);
  assert.equal(getEffectiveBridgeUrl('office', {}, defaults), '');
  assert.equal(
    getEffectiveBridgeUrl('office', { office: 'wss://my-office.trycloudflare.com' }, defaults),
    'wss://my-office.trycloudflare.com'
  );
  assert.equal(
    getEffectiveBridgeUrl('home', { home: '' }, defaults),
    ''
  );
});

test('parseTelemetryPayload parses valid telemetry JSON frames accurately', () => {
  const raw = JSON.stringify({
    type: 'telemetry',
    pcOnline: true,
    cpu: 47.6,
    ramPercent: 62.2,
    ramUsedGB: 19.91,
    ramTotalGB: 32,
    diskPercent: 71.8,
    diskUsedGB: 359.24,
    diskTotalGB: 500,
    gpuUtil: 38.4,
    gpuTemp: 59.7,
  });

  const parsed = parseTelemetryPayload(raw, BASE_TELEMETRY);
  assert.ok(parsed);
  assert.equal(parsed.pcOnline, true);
  assert.equal(parsed.telemetry.cpuPercent, 48);
  assert.equal(parsed.telemetry.ramPercent, 62);
  assert.equal(parsed.telemetry.ramUsedGb, 19.9);
  assert.equal(parsed.telemetry.ramTotalGb, 32);
  assert.equal(parsed.telemetry.diskPercent, 72);
  assert.equal(parsed.telemetry.diskUsedGb, 359.2);
  assert.equal(parsed.telemetry.diskTotalGb, 500);
  assert.equal(parsed.telemetry.gpuUtilPercent, 38);
  assert.equal(parsed.telemetry.gpuTempC, 60);
  assert.equal(parsed.telemetry.gpuName, 'RTX 4060');
});

test('parseTelemetryPayload clamps out-of-range metrics and preserves previous values on missing fields', () => {
  const parsed = parseTelemetryPayload(
    {
      type: 'telemetry',
      pcOnline: false,
      cpu: 185,
      gpuTemp: -10,
      ramUsedGB: 'not-a-number',
    },
    BASE_TELEMETRY
  );
  assert.ok(parsed);
  assert.equal(parsed.pcOnline, false);
  assert.equal(parsed.telemetry.cpuPercent, 100);
  assert.equal(parsed.telemetry.gpuTempC, 0);
  assert.equal(parsed.telemetry.ramUsedGb, BASE_TELEMETRY.ramUsedGb);
  assert.equal(parsed.telemetry.ramPercent, BASE_TELEMETRY.ramPercent);
});

test('parseTelemetryPayload rejects invalid JSON and non-telemetry messages', () => {
  assert.equal(parseTelemetryPayload('{broken json', BASE_TELEMETRY), null);
  assert.equal(parseTelemetryPayload({ type: 'ping' }, BASE_TELEMETRY), null);
  assert.equal(parseTelemetryPayload(null, BASE_TELEMETRY), null);
  assert.equal(parseTelemetryPayload('hello', BASE_TELEMETRY), null);
});
