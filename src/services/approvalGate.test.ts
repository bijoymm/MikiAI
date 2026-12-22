import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAuditLogEntry,
  buildAuditLogsCsv,
  classifyActionRisk,
  classifyDeviceCommandRisk,
  createApprovalRequest,
  isApprovalExpired,
  requiresOperatorApproval,
  resolveApprovalStatus,
} from './approvalGate';

describe('approvalGate', () => {
  it('classifies destructive actions and dangerous command targets as high risk', () => {
    assert.equal(classifyActionRisk('delete_file', 'report.pdf'), 'high');
    assert.equal(classifyActionRisk('send_email', 'client@example.com'), 'high');
    assert.equal(classifyActionRisk('open_app', 'rm -rf /tmp/foo'), 'high');
    assert.equal(requiresOperatorApproval('high'), true);
  });

  it('classifies mutating non-destructive actions as medium risk and reads as low', () => {
    assert.equal(classifyActionRisk('write_file', 'notes.md'), 'medium');
    assert.equal(classifyActionRisk('git_commit', 'chore: update'), 'medium');
    assert.equal(classifyActionRisk('open_browser', 'https://example.com'), 'low');
    assert.equal(requiresOperatorApproval('low'), false);
  });

  it('redacts secrets in approval requests and audit log targets', () => {
    const req = createApprovalRequest({
      actor: 'pc-agent',
      actionType: 'run_command',
      target: 'curl -H "Authorization: Bearer sk-1234567890abcdefghijklmnop"',
      summary: 'Execute test with AIzaSyDUMMY12345678901234567890123456',
      nowMs: 1_000_000,
      ttlMs: 30_000,
    });
    assert.equal(req.target.includes('sk-1234567890'), false);
    assert.equal(req.summary.includes('AIzaSyDUMMY'), false);

    const entry = buildAuditLogEntry({
      actor: 'pc-agent',
      actionType: 'run_command',
      target: 'token=ghp_123456789012345678901234567890123456',
      outcome: 'warn',
    });
    assert.equal(entry.target.includes('ghp_1234567890'), false);
  });

  it('enforces approval TTL expiry before approve/deny', () => {
    const req = createApprovalRequest({
      actor: 'mail-agent',
      actionType: 'send_email',
      target: 'ops@example.com',
      summary: 'Send quarterly report',
      nowMs: 1000,
      ttlMs: 15_000,
    });
    assert.equal(isApprovalExpired(req, 10_000), false);
    assert.equal(resolveApprovalStatus(req, 'approved', 10_000), 'approved');
    assert.equal(isApprovalExpired(req, 20_000), true);
    assert.equal(resolveApprovalStatus(req, 'approved', 20_000), 'expired');
  });

  it('escapes formula injection inside exported audit CSV', () => {
    const csv = buildAuditLogsCsv([
      buildAuditLogEntry({
        actor: 'system',
        actionType: 'run_command',
        target: '=CMD|" /C calc"!A0',
        outcome: 'error',
      }),
    ]);
    assert.equal(csv.includes('"\'=CMD|'), true);
  });

  it('classifies hybrid device_commands by toolName and payload action to stop approval bypass', () => {
    assert.equal(
      classifyDeviceCommandRisk('control_pc_app_and_terminal', { action: 'open_app', target: 'notepad' }),
      'low'
    );
    assert.equal(
      classifyDeviceCommandRisk('control_pc_app_and_terminal', { action: 'run_command', target: 'git status' }),
      'medium'
    );
    assert.equal(
      classifyDeviceCommandRisk('control_pc_app_and_terminal', { action: 'run_command', target: 'rm -rf /tmp/x' }),
      'high'
    );
    assert.equal(
      classifyDeviceCommandRisk('control_mouse_keyboard_screen', { action: 'screenshot' }),
      'low'
    );
    assert.equal(
      classifyDeviceCommandRisk('control_mouse_keyboard_screen', { action: 'click', x: 100, y: 200 }),
      'medium'
    );
    assert.equal(
      classifyDeviceCommandRisk('manage_local_files_and_docs', { action: 'list', folder: 'downloads' }),
      'low'
    );
    assert.equal(
      classifyDeviceCommandRisk('manage_local_files_and_docs', { action: 'write', folder: 'documents', filename: 'a.txt' }),
      'medium'
    );
    assert.equal(
      classifyDeviceCommandRisk('manage_local_files_and_docs', { action: 'delete', folder: 'downloads', filename: 'a.txt' }),
      'high'
    );
  });
});
