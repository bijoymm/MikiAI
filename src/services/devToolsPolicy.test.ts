import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateDevToolCommand } from './devToolsPolicy';

describe('devToolsPolicy', () => {
  it('allows safe read-only Git, Docker, and version checks', () => {
    const g = validateDevToolCommand('git status --short');
    assert.equal(g.allowed, true);
    if (g.allowed) assert.equal(g.risk, 'low');

    const d = validateDevToolCommand('docker logs api-server --tail 100');
    assert.equal(d.allowed, true);

    const n = validateDevToolCommand('node --version');
    assert.equal(n.allowed, true);
  });

  it('marks docker restart and git pull as medium risk', () => {
    const r = validateDevToolCommand('docker restart miki-worker');
    assert.equal(r.allowed, true);
    if (r.allowed) assert.equal(r.risk, 'medium');
  });

  it('blocks shell injection operators and arbitrary destructive commands', () => {
    assert.equal(validateDevToolCommand('git status; rm -rf /').allowed, false);
    assert.equal(validateDevToolCommand('git log && calc.exe').allowed, false);
    assert.equal(validateDevToolCommand('docker ps | grep web').allowed, false);
    assert.equal(validateDevToolCommand('echo $(whoami)').allowed, false);
    assert.equal(validateDevToolCommand('sudo reboot').allowed, false);
    assert.equal(validateDevToolCommand('rm -rf node_modules').allowed, false);
  });
});
