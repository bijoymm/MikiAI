import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hashCommandPinWithSalt,
  validatePinFormat,
  verifyStoredCommandPin,
} from './commandPin';

test('validatePinFormat accepts 4-8 numeric digits and rejects invalid inputs', () => {
  assert.equal(validatePinFormat('1234').ok, true);
  assert.equal(validatePinFormat('98765432').ok, true);
  assert.equal(validatePinFormat('123').ok, false);
  assert.equal(validatePinFormat('123456789').ok, false);
  assert.equal(validatePinFormat('12ab').ok, false);
  assert.equal(validatePinFormat('').ok, false);
});

test('hashCommandPinWithSalt produces distinct salted hashes and verifies accurately', async () => {
  const hashA = await hashCommandPinWithSalt('2580', 'salt_alpha');
  const hashB = await hashCommandPinWithSalt('2580', 'salt_beta');
  assert.notEqual(hashA, hashB);
  assert.equal(hashA.includes('2580'), false);

  const stored = { saltHex: 'salt_alpha', hashHex: hashA, updatedAt: new Date().toISOString() };
  assert.equal(await verifyStoredCommandPin('2580', stored), true);
  assert.equal(await verifyStoredCommandPin('0000', stored), false);
  assert.equal(await verifyStoredCommandPin('', stored), false);
});
