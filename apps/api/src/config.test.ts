import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_GROQ_MODEL, loadConfig, modelName } from './config';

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

  it('requires GROQ_API_KEY when the provider is groq', () => {
    expect(() => loadConfig({ LLM_PROVIDER: 'groq' })).toThrow(/GROQ_API_KEY/);
    expect(() => loadConfig({ LLM_PROVIDER: 'groq', GROQ_API_KEY: '' })).toThrow(/GROQ_API_KEY/);
  });

  it('accepts groq with a key and reports the configured model', () => {
    const config = loadConfig({ LLM_PROVIDER: 'groq', GROQ_API_KEY: 'gsk_test' });
    expect(config.LLM_MODEL).toBe(DEFAULT_GROQ_MODEL);
    expect(modelName(config)).toBe(DEFAULT_GROQ_MODEL);
    expect(modelName(loadConfig({ LLM_PROVIDER: 'groq', GROQ_API_KEY: 'k', LLM_MODEL: 'openai/gpt-oss-20b' }))).toBe(
      'openai/gpt-oss-20b',
    );
  });

  it('does not require a key for the mock and keeps its own model name', () => {
    expect(modelName(loadConfig({ LLM_MODEL: 'ignored' }))).toBe('mock-recorded');
  });

  it('enables the cross-check by default and accepts only true or false', () => {
    expect(loadConfig({}).LLM_CROSS_CHECK).toBe(true);
    expect(loadConfig({ LLM_CROSS_CHECK: 'false' }).LLM_CROSS_CHECK).toBe(false);
    expect(() => loadConfig({ LLM_CROSS_CHECK: 'yes' })).toThrow(/LLM_CROSS_CHECK/);
  });

  it('fails fast with every invalid variable named', () => {
    expect(() => loadConfig({ PORT: 'abc', LLM_PROVIDER: 'openai' })).toThrow(ConfigError);
    expect(() => loadConfig({ PORT: 'abc', LLM_PROVIDER: 'openai' })).toThrow(/PORT[\s\S]*LLM_PROVIDER/);
  });
});
