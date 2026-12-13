import type { FastifyPluginAsync } from 'fastify';
import type { HealthResponse } from '@strata/shared';
import { modelName, type Config } from '../config';
import { PROMPT_VERSION } from '../triage/prompt';

export const healthRoutes: FastifyPluginAsync<{ config: Config }> = async (app, { config }) => {
  // An async handler just returns the body: Fastify serializes it and sends 200.
  // logLevel 'warn' keeps the Docker healthcheck (every 5 s) out of the request logs.
  app.get('/health', { logLevel: 'warn' }, async (): Promise<HealthResponse> => ({
    status: 'ok',
    provider: config.LLM_PROVIDER,
    model: modelName(config),
    promptVersion: PROMPT_VERSION,
  }));
};
