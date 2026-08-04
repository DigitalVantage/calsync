/**
 * Composition root: configuration -> tokens -> calendar adapters.
 *
 * Kept separate from bin/calsync.js because the entrypoint owns the process
 * lifecycle and this owns the wiring. That split lets the integration test build
 * the same set of objects while substituting its own fetch.
 */

import { createGoogleCalendar } from './google.js';
import { createGraphCalendar } from './graph.js';
import { createHttpClient } from './http.js';
import { createStore } from './store.js';
import { createTokenProvider } from './tokens.js';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const MS_SCOPE = 'offline_access Calendars.ReadWrite';

export function createCalendars({ cfg, log, http, store }) {
  const client = http ?? createHttpClient({ retries: cfg.httpRetries, log });
  const tokenStore = store ?? createStore(cfg.tokenStorePath, log);

  const google = createGoogleCalendar({
    http: client,
    calendarId: cfg.google.calendarId,
    getToken: createTokenProvider({
      name: 'google',
      tokenUrl: GOOGLE_TOKEN_URL,
      params: { client_id: cfg.google.clientId, client_secret: cfg.google.clientSecret },
      refreshToken: cfg.google.refreshToken,
      http: client,
      store: tokenStore,
      log,
    }),
  });

  const graph = createGraphCalendar({
    http: client,
    getToken: createTokenProvider({
      name: 'ms',
      tokenUrl: `https://login.microsoftonline.com/${encodeURIComponent(cfg.ms.tenant)}/oauth2/v2.0/token`,
      params: { client_id: cfg.ms.clientId, scope: MS_SCOPE },
      refreshToken: cfg.ms.refreshToken,
      http: client,
      store: tokenStore,
      log,
    }),
  });

  return { google, graph };
}
