/**
 * HTTP client for both APIs. The one place that knows about retries.
 *
 * Google and Graph both throttle, and both can answer 429 or 503 on a larger
 * sync window. Without retries a run breaks halfway through, leaving some copies
 * uncreated - and on the next run that shows up as "missing events" rather than
 * as a network error.
 */

const RETRIABLE = new Set([429, 500, 502, 503, 504]);
const MAX_BACKOFF_MS = 30_000;

// Without a deadline a stalled connection parks the whole pass indefinitely:
// in continuous mode the loop never reaches its next iteration, the heartbeat
// goes stale and the container gets restarted with nothing in the log to say
// why. 30s is far beyond what either API needs for a full page of events.
const DEFAULT_TIMEOUT_MS = 30_000;

export class HttpError extends Error {
  constructor(status, method, url, body) {
    super(`${method} ${shortUrl(url)} -> ${status}: ${preview(body)}`);
    this.name = 'HttpError';
    this.status = status;
    this.body = body;
  }
}

/** URL without the query - no point carrying 400 characters of params into logs. */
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

/** Retry-After comes either as a number of seconds or as an HTTP date. */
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
  timeoutMs = DEFAULT_TIMEOUT_MS,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  random = Math.random,
  log = noopLog,
} = {}) {
  // Jitter spreads the retries out so both directions do not hit the API in step.
  const backoffMs = (attempt) => Math.round(Math.min(MAX_BACKOFF_MS, 500 * 2 ** attempt) * (0.5 + random()));

  async function send(url, init, { tolerate = [] } = {}) {
    const method = init.method ?? 'GET';

    for (let attempt = 0; ; attempt++) {
      let res;
      let text;
      try {
        // A fresh deadline per attempt - a signal created once would already be
        // spent by the time the second attempt starts. Reading the body sits
        // inside the same guard, because a connection can just as well stall
        // halfway through the response as before the headers arrive.
        res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });

        if (tolerate.includes(res.status)) return null;
        if (res.status === 204) return null;

        text = await res.text();
      } catch (cause) {
        if (attempt >= retries) {
          throw new Error(`${method} ${shortUrl(url)} - network error: ${cause.message}`, { cause });
        }
        const wait = backoffMs(attempt);
        log.warn(`${method} ${shortUrl(url)} - ${cause.message}, retrying in ${wait}ms`);
        await sleep(wait);
        continue;
      }

      if (res.ok) return parseJson(text);

      // Google signals throttling as a 403 with a specific reason in the body.
      const throttled = RETRIABLE.has(res.status) || (res.status === 403 && /ateLimitExceeded/.test(text));
      if (throttled && attempt < retries) {
        const wait = retryAfterMs(res.headers.get('retry-after')) ?? backoffMs(attempt);
        log.warn(`${method} ${shortUrl(url)} -> ${res.status}, retrying in ${wait}ms`);
        await sleep(wait);
        continue;
      }

      throw new HttpError(res.status, method, url, parseJson(text));
    }
  }

  return {
    /** JSON request with a Bearer token. `tolerate` returns null instead of throwing. */
    json(url, { token, method = 'GET', body, headers = {}, tolerate = [] } = {}) {
      const init = { method, headers: { Accept: 'application/json', ...headers } };
      if (token) init.headers.Authorization = `Bearer ${token}`;
      if (body !== undefined) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      return send(String(url), init, { tolerate });
    },

    /** Form POST - the OAuth endpoints on both sides do not accept JSON. */
    form(url, params) {
      return send(String(url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params),
      });
    },
  };
}
