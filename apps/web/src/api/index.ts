import { createFakeApi } from './fake/fake-api';
import type { TriageApi } from './triage-api';

// Interim: the in-browser fake stands in until the HTTP + SSE client exists.
export const defaultApi: TriageApi = createFakeApi();

export { ApiError, errorBody, type TriageApi } from './triage-api';
