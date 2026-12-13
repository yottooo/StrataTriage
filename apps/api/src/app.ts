import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { ERROR_HTTP_STATUS, type ApiErrorBody } from '@strata/shared';
import type { Config } from './config';
import { healthRoutes } from './routes/health';

export interface AppDeps {
  config: Config;
}

const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Builds the app without listening on a port, so tests drive it in memory with `app.inject()`.
 * Dependencies come in as arguments: tests pass their own config (and later a fake model and store).
 */
export function buildApp({ config }: AppDeps): FastifyInstance {
  const app = Fastify({
    logger: { level: config.LOG_LEVEL },
    // Reuse a caller's request id (e.g. from nginx) or create one. It appears on every log line as reqId.
    requestIdHeader: REQUEST_ID_HEADER,
    genReqId: () => randomUUID(),
  });

  // Echo the id back so a user-reported problem can be matched to the server logs.
  app.addHook('onRequest', async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  app.register(healthRoutes, { prefix: '/api', config });

  // Unknown routes answer in the same typed error shape as every other failure.
  app.setNotFoundHandler(async (request, reply) => {
    const body: ApiErrorBody = {
      code: 'NOT_FOUND',
      message: `No route for ${request.method} ${request.url}`,
      retryable: false,
    };
    return reply.code(ERROR_HTTP_STATUS.NOT_FOUND).send(body);
  });

  return app;
}
