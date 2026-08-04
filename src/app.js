/**
 * Zlozenie aplikacji: konfiguracja -> tokeny -> adaptery kalendarzy.
 *
 * Osobno od bin/calsync.js, bo entrypoint odpowiada za cykl zycia procesu, a
 * to za okablowanie. Dzieki temu test integracyjny moze zbudowac ten sam zestaw
 * obiektow, podstawiajac wlasny fetch.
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
