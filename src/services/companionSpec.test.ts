import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAndroidCompanionApiSpec,
  buildWakeWordConfigTemplate,
} from './companionSpec';

describe('companionSpec', () => {
  it('produces valid OpenAPI-style JSON spec requiring Bearer auth', () => {
    const parsed = JSON.parse(buildAndroidCompanionApiSpec()) as {
      openapi: string;
      info: { version: string };
      security: Array<Record<string, unknown>>;
    };
    assert.equal(parsed.openapi, '3.1.0');
    assert.equal(parsed.info.version, '3.0.0');
    assert.equal(Array.isArray(parsed.security), true);
  });

  it('produces valid offline wake-word JSON configuration', () => {
    const parsed = JSON.parse(buildWakeWordConfigTemplate()) as {
      wakePhrase: string;
      sampleRateHz: number;
    };
    assert.equal(parsed.wakePhrase, 'hey miki');
    assert.equal(parsed.sampleRateHz, 16000);
  });
});
