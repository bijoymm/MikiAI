/**
 * MIKI Safe Email Draft Exporter & Google Workspace Readiness (Phase 6)
 * ---------------------------------------------------------------------
 * Gmail/Google Calendar OAuth is NOT connected unless configured via OAuth.
 * Instead of pretending to send emails, this builds safe RFC-style .eml
 * draft artifacts (with CRLF header neutralization) saved to File Downloads.
 */

export const EMAIL_ADDRESS_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function sanitizeHeaderLine(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
}

export function isValidEmailAddress(value: string): boolean {
  return EMAIL_ADDRESS_RE.test(sanitizeHeaderLine(value));
}

export interface EmailDraftInput {
  to: string;
  subject: string;
  body: string;
  fromName?: string;
}

export function buildEmlDraft(input: EmailDraftInput): { ok: true; content: string } | { ok: false; error: string } {
  const to = sanitizeHeaderLine(input.to);
  const subject = sanitizeHeaderLine(input.subject);
  const body = input.body.replace(/\r\n/g, '\n').trim();
  const fromName = sanitizeHeaderLine(input.fromName || 'MIKI Command Center');

  if (!isValidEmailAddress(to)) {
    return { ok: false, error: 'Enter a valid recipient email address.' };
  }
  if (!subject) {
    return { ok: false, error: 'Enter an email subject.' };
  }
  if (!body) {
    return { ok: false, error: 'Enter email body text.' };
  }

  const dateStr = new Date().toUTCString();
  const lines = [
    `From: "${fromName.replace(/"/g, '')}" <draft@local.invalid>`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `Date: ${dateStr}`,
    'X-Unsent: 1',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    body,
    '',
  ];

  return { ok: true, content: lines.join('\r\n') };
}
