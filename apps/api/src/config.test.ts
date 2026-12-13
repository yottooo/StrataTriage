import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config';

describe('loadConfig', () => {
  it('applies defaults when nothing is set', () => {
    expect(loadConfig({})).toMatchObject({
      PORT: 3000,
      HOST: '0.0.0.0',
      LLM_PROVIDER: 'mock',
      REVIEW_CONFIDENCE_THRESHOLD: 0.6,
    });
  });

  it('coerces numeric strings and treats empty values as unset', () => {
    expect(loadConfig({ PORT: '8081', LLM_TIMEOUT_MS: '' })).toMatchObject({ PORT: 8081, LLM_TIMEOUT_MS: 15_000 });
  });

  it('fails fast with every invalid variable named', () => {
    expect(() => loadConfig({ PORT: 'abc', LLM_PROVIDER: 'openai' })).toThrow(ConfigError);
    expect(() => loadConfig({ PORT: 'abc', LLM_PROVIDER: 'openai' })).toThrow(/PORT[\s\S]*LLM_PROVIDER/);
  });
});
