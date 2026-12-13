import type { FastifyPluginAsync } from 'fastify';
import type { HealthResponse } from '@strata/shared';
import { modelName, type Config } from '../config';

export const healthRoutes: FastifyPluginAsync<{ config: Config }> = async (app, { config }) => {
  // An async handler just returns the body: Fastify serializes it and sends 200.
  app.get('/health', async (): Promise<HealthResponse> => ({
    status: 'ok',
    provider: config.LLM_PROVIDER,
    model: modelName(config),
  }));
};
