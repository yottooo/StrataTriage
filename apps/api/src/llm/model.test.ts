import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { createModel } from './model';

describe('createModel', () => {
  it('wires the mock by default', () => {
    expect(createModel(loadConfig({}))).toMatchObject({ provider: 'mock', modelId: 'mock-recorded' });
  });

  it('wires Groq with the configured model without calling the network', () => {
    const handle = createModel(loadConfig({ LLM_PROVIDER: 'groq', GROQ_API_KEY: 'gsk_test', LLM_MODEL: 'openai/gpt-oss-20b' }));
    expect(handle).toMatchObject({ provider: 'groq', modelId: 'openai/gpt-oss-20b' });
    expect(handle.model).toMatchObject({ provider: expect.stringContaining('groq'), modelId: 'openai/gpt-oss-20b' });
  });
});
