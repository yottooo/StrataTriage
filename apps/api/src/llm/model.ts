import type { LanguageModel } from 'ai';
import { createGroq } from '@ai-sdk/groq';
import type { LlmProvider } from '@strata/shared';
import { modelName, type Config } from '../config';
import { createMockModel } from './mock-model';

export interface ModelHandle {
  model: LanguageModel;
  provider: LlmProvider;
  modelId: string;
}

/**
 * The one place that knows which provider is behind `LanguageModel`.
 * Everything downstream (prompt, parsing, validation, retries) is provider-agnostic.
 */
export function createModel(config: Config): ModelHandle {
  switch (config.LLM_PROVIDER) {
    case 'mock':
      return {
        model: createMockModel({ chunkDelayMs: config.MOCK_CHUNK_DELAY_MS }),
        provider: 'mock',
        modelId: modelName(config),
      };
    case 'groq': {
      // loadConfig guarantees the key is present for groq; the check keeps the type honest.
      if (!config.GROQ_API_KEY) throw new Error('GROQ_API_KEY is required when LLM_PROVIDER=groq');
      const groq = createGroq({ apiKey: config.GROQ_API_KEY });
      return { model: groq(config.LLM_MODEL), provider: 'groq', modelId: modelName(config) };
    }
  }
}
