import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import zlib from 'node:zlib';
import type { MemoryEntry } from '../types/miki';
import {
  buildMemoryContextBlock,
  buildStartupGreeting,
  detectMemorySaveIntent,
  mergeMemoriesPreserveLocal,
} from './memoryAndGreeting';

const require = createRequire(import.meta.url);
const { extractPdfTextFromBuffer } = require('../../electron/pdfReader.cjs') as {
  extractPdfTextFromBuffer: (buf: Buffer) => { ok: boolean; text: string; error?: string };
};

test('buildStartupGreeting returns warm time-of-day Bengali greeting', () => {
  assert.ok(buildStartupGreeting('Munna', new Date('2026-05-01T08:00:00')).includes('সুপ্রভাত'));
  assert.ok(buildStartupGreeting('Munna', new Date('2026-05-01T14:00:00')).includes('শুভ দুপুর'));
  assert.ok(buildStartupGreeting('Munna', new Date('2026-05-01T19:00:00')).includes('শুভ সন্ধ্যা'));
  assert.ok(buildStartupGreeting('Munna', new Date('2026-05-01T23:00:00')).includes('Munna'));
});

test('detectMemorySaveIntent detects BN, Banglish, and EN memory saves without hijacking questions', () => {
  const m1 = detectMemorySaveIntent('মনে রাখো আমার জন্মদিন ১২ মে');
  assert.ok(m1);
  assert.ok(m1.content.includes('জন্মদিন'));

  const m2 = detectMemorySaveIntent('Remember that my agency is Mavxon Studio');
  assert.ok(m2);
  assert.ok(m2.content.includes('Mavxon Studio'));

  const m3 = detectMemorySaveIntent('আমার ওয়েবসাইট হলো https://mavxon.com');
  assert.ok(m3);
  assert.equal(m3.category, 'Project');
  assert.equal(m3.title, 'Website Info');

  // Questions asking to recall should NOT save as memory
  assert.equal(detectMemorySaveIntent('আমার ওয়েবসাইট কী ছিল?'), null);
  assert.equal(detectMemorySaveIntent('Do you remember my website?'), null);
});

test('mergeMemoriesPreserveLocal keeps unsynced local memories intact', () => {
  const local: MemoryEntry[] = [
    {
      id: 'local-1',
      title: 'Website Info',
      content: 'https://mavxon.com',
      category: 'Project',
      relevance: 99,
      updatedAt: '2026-05-01',
    },
  ];
  const remote: MemoryEntry[] = [
    {
      id: 'rem-1',
      title: 'Favorite Color',
      content: 'Cyber Navy',
      category: 'Preference',
      relevance: 95,
      updatedAt: '2026-05-01',
    },
  ];

  const merged = mergeMemoriesPreserveLocal(local, remote);
  assert.equal(merged.length, 2);
  assert.ok(merged.some((m) => m.title === 'Website Info'));
  assert.ok(merged.some((m) => m.title === 'Favorite Color'));

  const ctx = buildMemoryContextBlock(merged, [{ title: 'Agency Guide', content: 'Build fast apps' }]);
  assert.ok(ctx.includes('https://mavxon.com'));
  assert.ok(ctx.includes('Agency Guide'));
});

test('extractPdfTextFromBuffer reads both plain and FlateDecode PDF streams', () => {
  const plainPdf = Buffer.from(
    '%PDF-1.4\n1 0 obj << /Length 44 >> stream\nBT /F1 12 Tf (Hello MIKI PDF!) Tj ET\nendstream endobj\n%%EOF',
    'latin1'
  );
  const plainRes = extractPdfTextFromBuffer(plainPdf);
  assert.equal(plainRes.ok, true);
  assert.ok(plainRes.text.includes('Hello MIKI PDF!'));

  const compressed = zlib.deflateSync(
    Buffer.from('BT /F1 12 Tf [(Compressed ) -20 (Boss Note)] TJ ET', 'latin1')
  );
  const header = Buffer.from(
    `%PDF-1.4\n1 0 obj << /Filter /FlateDecode /Length ${compressed.length} >> stream\n`,
    'latin1'
  );
  const footer = Buffer.from('\nendstream endobj\n%%EOF', 'latin1');
  const flatePdf = Buffer.concat([header, compressed, footer]);
  const extracted = extractPdfTextFromBuffer(flatePdf);
  assert.equal(extracted.ok, true);
  assert.ok(extracted.text.includes('Compressed'));
  assert.ok(extracted.text.includes('Boss Note'));
});
