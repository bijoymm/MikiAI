import test from 'node:test';
import assert from 'node:assert/strict';
import type { KnowledgeDoc } from '../types/miki';
import {
  estimateChunkCount,
  isMissingTableError,
  isUuid,
  sanitizeAvatarUrl,
  searchKnowledgeEntries,
} from './supabaseStore';

const DOCS: KnowledgeDoc[] = [
  {
    id: 'k1',
    title: 'Mavxon Agency Brand Guide',
    projectName: 'Mavxon',
    source: 'Project',
    tags: ['agency', 'branding', 'client'],
    content: 'Primary color is cyber navy #060D1A. Monthly retainer package starts at $1500.',
    chunks: 1,
    lastIndexed: 'Now',
    status: 'indexed',
  },
  {
    id: 'k2',
    title: 'Client Onboarding Checklist',
    projectName: 'Operations',
    source: 'Note',
    tags: ['sop'],
    content: 'Collect logo, domain DNS access, and social media handles before kickoff.',
    chunks: 1,
    lastIndexed: 'Now',
    status: 'indexed',
  },
];

test('searchKnowledgeEntries ranks title/project matches highest', () => {
  const matches = searchKnowledgeEntries(DOCS, 'Mavxon retainer');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].doc.id, 'k1');

  const checklist = searchKnowledgeEntries(DOCS, 'domain DNS onboarding');
  assert.equal(checklist[0].doc.id, 'k2');
});

test('sanitizeAvatarUrl allows https, data:image, and bundled asset paths only', () => {
  assert.equal(sanitizeAvatarUrl('https://example.com/pic.png'), 'https://example.com/pic.png');
  assert.equal(sanitizeAvatarUrl('/src/assets/images/op.jpg'), '/src/assets/images/op.jpg');
  assert.equal(sanitizeAvatarUrl('data:image/png;base64,abc123'), 'data:image/png;base64,abc123');
  assert.equal(sanitizeAvatarUrl('javascript:alert(1)'), '');
});

test('isUuid, isMissingTableError, and estimateChunkCount behave deterministically', () => {
  assert.equal(isUuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isUuid('doc-1'), false);
  assert.equal(isMissingTableError({ code: 'PGRST205', message: 'table missing' }), true);
  assert.equal(isMissingTableError({ code: '42P01', message: 'relation does not exist' }), true);
  assert.equal(isMissingTableError({ code: '23505', message: 'duplicate key' }), false);
  assert.equal(estimateChunkCount('a'.repeat(1000)), 3);
});
