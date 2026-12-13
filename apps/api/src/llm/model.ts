import type { LanguageModel } from 'ai';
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
 * A real provider is one more `case` here (phase 7).
 */
export function createModel(config: Config): ModelHandle {
  switch (config.LLM_PROVIDER) {
    case 'mock':
      return {
        model: createMockModel({ chunkDelayMs: config.MOCK_CHUNK_DELAY_MS }),
        provider: 'mock',
        modelId: modelName(config),
      };
  }
}
