import type { FastifyError, FastifyInstance, FastifyReply } from 'fastify';
import { ERROR_HTTP_STATUS, type ApiErrorBody, type ErrorCode } from '@strata/shared';
import { errorBody } from '../llm/errors';
import { redact } from './redact';

/** Sends the typed error body with the HTTP status its code maps to. */
export function sendError(reply: FastifyReply, code: ErrorCode, message?: string, status = ERROR_HTTP_STATUS[code]) {
  const body: ApiErrorBody = { ...errorBody(code), ...(message ? { message } : {}) };
  return reply.code(status).send(body);
}

/** Fastify's own request errors, with a fixed client message (their text can echo input). */
const FASTIFY_REQUEST_ERRORS: Record<string, string> = {
  FST_ERR_CTP_INVALID_JSON_BODY: 'The request body is not valid JSON.',
  FST_ERR_CTP_EMPTY_JSON_BODY: 'The request body is empty.',
  FST_ERR_CTP_BODY_TOO_LARGE: 'The request body is too large.',
  FST_ERR_CTP_INVALID_MEDIA_TYPE: 'Send the request body as application/json.',
  FST_ERR_CTP_INVALID_CONTENT_LENGTH: 'The Content-Length header does not match the body.',
};

/**
 * Every failure leaves the API as an `ApiErrorBody`. This is Fastify's version of an
 * Express error middleware `(err, req, res, next)`: thrown errors and rejected promises
 * from any handler end up here.
 */
export function registerErrorHandling(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError, request, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      // Malformed JSON, wrong content type, body too large: the client's fault, keep the status.
      const message = FASTIFY_REQUEST_ERRORS[err.code] ?? 'The request is invalid.';
      return sendError(reply, 'VALIDATION_FAILED', message, status);
    }
    // A bug: log it (redacted) for us, and send the client only the generic typed body.
    request.log.error({ event: 'unhandled_error', code: err.code, error: redact(`${err.name}: ${err.message}`) });
    return sendError(reply, 'INTERNAL');
  });

  // Unknown routes answer in the same typed shape as every other failure.
  app.setNotFoundHandler((request, reply) =>
    sendError(reply, 'NOT_FOUND', `No route for ${request.method} ${request.url.split('?')[0]}`),
  );
}
