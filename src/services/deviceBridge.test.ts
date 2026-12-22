import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isDeviceHeartbeatFresh, normalizeDeviceCommandRow } from './deviceBridge';

describe('deviceBridge', () => {
  it('checks desktop heartbeat freshness accurately within threshold', () => {
    const now = Date.parse('2026-12-22T09:00:00Z');
    assert.equal(isDeviceHeartbeatFresh('2026-12-22T08:59:30Z', now, 45_000), true);
    assert.equal(isDeviceHeartbeatFresh('2026-12-22T08:58:00Z', now, 45_000), false);
    assert.equal(isDeviceHeartbeatFresh(null, now), false);
  });

  it('normalizes Supabase device_commands rows safely with fallback defaults', () => {
    const cmd = normalizeDeviceCommandRow({
      id: 'cmd-1',
      user_id: 'u-1',
      target_device: 'office',
      tool_name: 'control_pc_app_and_terminal',
      payload: { action: 'open_app', target: 'vscode' },
      risk_level: 'low',
      status: 'queued',
    });
    assert.equal(cmd.targetDevice, 'office');
    assert.equal(cmd.toolName, 'control_pc_app_and_terminal');
    assert.equal(cmd.status, 'queued');
  });
});
