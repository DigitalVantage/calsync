/**
 * Klient HTTP dla obu API. Jedyne miejsce, ktore wie o ponawianiu zapytan.
 *
 * Google i Graph limituja ruch i oba potrafia odpowiedziec 429 albo 503 przy
 * wiekszym oknie synchronizacji. Bez ponawiania przebieg przerywa sie w polowie,
 * zostawiajac czesc kopii nieutworzonych - a przy nastepnym przebiegu widac to
 * jako "brakujace zdarzenia", nie jako blad sieci.
 */

const RETRIABLE = new Set([429, 500, 502, 503, 504]);
const MAX_BACKOFF_MS = 30_000;

export class HttpError extends Error {
  constructor(status, method, url, body) {
    super(`${method} ${shortUrl(url)} -> ${status}: ${preview(body)}`);
    this.name = 'HttpError';
    this.status = status;
    this.body = body;
  }
}

/** Adres bez query - w logach nie ma po co miec 400 znakow parametrow. */
function shortUrl(url) {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return String(url);
  }
}

function preview(body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return String(text ?? '').slice(0, 400);
}

function parseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Retry-After bywa liczba sekund albo data HTTP. */
function retryAfterMs(header) {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}

const noopLog = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };

export function createHttpClient({
  fetchImpl = globalThis.fetch,
  retries = 4,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  random = Math.random,
  log = noopLog,
} = {}) {
  // Jitter rozrzuca ponowienia, zeby oba kierunki nie wracaly do API rownoczesnie.
  const backoffMs = (attempt) => Math.round(Math.min(MAX_BACKOFF_MS, 500 * 2 ** attempt) * (0.5 + random()));

  async function send(url, init, { tolerate = [] } = {}) {
    const method = init.method ?? 'GET';

    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetchImpl(url, init);
      } catch (cause) {
        if (attempt >= retries) {
          throw new Error(`${method} ${shortUrl(url)} - blad sieci: ${cause.message}`, { cause });
        }
        const wait = backoffMs(attempt);
        log.warn(`${method} ${shortUrl(url)} - ${cause.message}, ponawiam za ${wait}ms`);
        await sleep(wait);
        continue;
      }

      if (tolerate.includes(res.status)) return null;
      if (res.status === 204) return null;

      const text = await res.text();
      if (res.ok) return parseJson(text);

      // Google sygnalizuje limit jako 403 z konkretnym powodem w tresci.
      const throttled = RETRIABLE.has(res.status) || (res.status === 403 && /ateLimitExceeded/.test(text));
      if (throttled && attempt < retries) {
        const wait = retryAfterMs(res.headers.get('retry-after')) ?? backoffMs(attempt);
        log.warn(`${method} ${shortUrl(url)} -> ${res.status}, ponawiam za ${wait}ms`);
        await sleep(wait);
        continue;
      }

      throw new HttpError(res.status, method, url, parseJson(text));
    }
  }

  return {
    /** Zapytanie JSON z tokenem Bearer. `tolerate` zwraca null zamiast rzucac. */
    json(url, { token, method = 'GET', body, headers = {}, tolerate = [] } = {}) {
      const init = { method, headers: { Accept: 'application/json', ...headers } };
      if (token) init.headers.Authorization = `Bearer ${token}`;
      if (body !== undefined) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      return send(String(url), init, { tolerate });
    },

    /** POST formularza - endpointy OAuth obu dostawcow nie przyjmuja JSON-a. */
    form(url, params) {
      return send(String(url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params),
      });
    },
  };
}
