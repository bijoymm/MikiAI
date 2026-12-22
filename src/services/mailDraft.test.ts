import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildEmlDraft, isValidEmailAddress, sanitizeHeaderLine } from './mailDraft';

describe('mailDraft', () => {
  it('strips CRLF characters from headers and validates recipient emails', () => {
    assert.equal(sanitizeHeaderLine('Hello\r\nBcc: evil@attacker.test'), 'Hello Bcc: evil@attacker.test');
    assert.equal(isValidEmailAddress('ops@mavxon.com'), true);
    assert.equal(isValidEmailAddress('not-an-email'), false);
  });

  it('builds a safe X-Unsent draft and rejects malformed headers', () => {
    const res = buildEmlDraft({
      to: 'client@example.com',
      subject: 'Project\r\nInjected: yes',
      body: 'Hello from MIKI.',
      fromName: 'Munna',
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.content.includes('X-Unsent: 1'), true);
      assert.equal(res.content.includes('Subject: Project Injected: yes'), true);
      assert.equal(res.content.includes('\r\nInjected:'), false);
    }

    const bad = buildEmlDraft({ to: 'bad', subject: 'Hi', body: 'Test' });
    assert.equal(bad.ok, false);
  });
});
