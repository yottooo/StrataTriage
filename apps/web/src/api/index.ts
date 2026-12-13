import { createHttpApi } from './http-api';
import type { TriageApi } from './triage-api';

// The real backend over HTTP + SSE. Tests pass the in-browser fake to <App api={…}> instead.
export const defaultApi: TriageApi = createHttpApi();

export { ApiError, errorBody, type TriageApi } from './triage-api';
