import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config';
import { registerErrorHandling } from './lib/http-errors';
import { createModel } from './llm/model';
import { healthRoutes } from './routes/health';
import { ticketRoutes } from './routes/tickets';
import { InMemoryTicketStore, type TicketStore } from './store/ticket-store';
import { createTriageService, type TriageService } from './triage/triage-service';

export interface AppDeps {
  config: Config;
  /** Defaults to the model chosen by `config.LLM_PROVIDER`. Tests pass their own. */
  triage?: TriageService;
  /** Defaults to a fresh in-memory store. */
  store?: TicketStore;
}

const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Builds the app without listening on a port, so tests drive it in memory with `app.inject()`.
 * Dependencies come in as arguments (like passing them to an Express app factory), never as globals.
 */
export function buildApp({ config, triage, store = new InMemoryTicketStore() }: AppDeps): FastifyInstance {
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

  registerErrorHandling(app);

  const triageService = triage ?? defaultTriageService(config, app);
  app.register(healthRoutes, { prefix: '/api', config });
  app.register(ticketRoutes, { prefix: '/api', triage: triageService, store });

  return app;
}

function defaultTriageService(config: Config, app: FastifyInstance): TriageService {
  const { model, provider, modelId } = createModel(config);
  return createTriageService({
    model,
    provider,
    modelId,
    logger: app.log,
    timeoutMs: config.LLM_TIMEOUT_MS,
    maxRetries: config.LLM_MAX_RETRIES,
    reviewThreshold: config.REVIEW_CONFIDENCE_THRESHOLD,
    crossCheck: config.LLM_CROSS_CHECK,
  });
}
