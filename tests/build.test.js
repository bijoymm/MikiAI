import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextVersion } from '../scripts/build-version.mjs';

test('local builds bump patch and release jobs share the same version', () => {
  assert.equal(nextVersion(nextVersion('1.0.9', {}), {}), '1.0.11');
  assert.equal(nextVersion('1.0.9', { MIKI_BUILD_VERSION: '1.1.0-beta.1' }), '1.1.0-beta.1');
  assert.throws(() => nextVersion('1.0.1', { MIKI_BUILD_VERSION: 'invalid' }));
});
