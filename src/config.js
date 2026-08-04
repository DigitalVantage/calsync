/**
 * calsync configuration - environment variables only.
 *
 * loadConfig is a pure function: it takes env and argv as arguments and reads
 * nothing from the process. That way tests never touch process.env, and every
 * configuration error is reported at once instead of one per restart.
 */

const DIRECTIONS = new Set(['both', 'g2o', 'o2g']);
const LOG_LEVELS = new Set(['error', 'warn', 'info', 'debug']);

export function loadConfig(env = {}, argv = []) {
  const errors = [];

  const text = (key, fallback = '') => {
    const v = env[key];
    return v === undefined || v === '' ? fallback : String(v).trim();
  };

  const required = (key) => {
    const v = text(key);
    if (!v) errors.push(`missing required variable ${key}`);
    return v;
  };

  const number = (key, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
    const raw = text(key);
    if (!raw) return fallback;
    const v = Number(raw);
    if (!Number.isFinite(v) || v < min || v > max) {
      errors.push(`${key}=${raw} - expected a number between ${min} and ${max}`);
      return fallback;
    }
    return v;
  };

  const flag = (key, fallback) => {
    const raw = text(key);
    if (!raw) return fallback;
    if (/^(1|true|yes|on)$/i.test(raw)) return true;
    if (/^(0|false|no|off)$/i.test(raw)) return false;
    errors.push(`${key}=${raw} - expected true/false`);
    return fallback;
  };

  const oneOf = (key, allowed, fallback) => {
    const raw = text(key).toLowerCase();
    if (!raw) return fallback;
    if (!allowed.has(raw)) {
      errors.push(`${key}=${raw} - allowed: ${[...allowed].join(', ')}`);
      return fallback;
    }
    return raw;
  };

  const cfg = {
    google: {
      clientId: required('GOOGLE_CLIENT_ID'),
      clientSecret: required('GOOGLE_CLIENT_SECRET'),
      refreshToken: required('GOOGLE_REFRESH_TOKEN'),
      calendarId: text('GOOGLE_CALENDAR_ID', 'primary'),
    },
    ms: {
      tenant: text('MS_TENANT', 'common'),
      clientId: required('MS_CLIENT_ID'),
      refreshToken: required('MS_REFRESH_TOKEN'),
    },
    windowPastDays: number('WINDOW_PAST_DAYS', 7, { max: 3650 }),
    windowFutureDays: number('WINDOW_FUTURE_DAYS', 180, { min: 1, max: 3650 }),
    copyTitles: flag('COPY_TITLES', false),
    busyTitle: text('BUSY_TITLE', 'Zajete'),
    skipAllDay: flag('SKIP_ALL_DAY', true),
    directions: oneOf('DIRECTIONS', DIRECTIONS, 'both'),
    dryRun: flag('DRY_RUN', false) || argv.includes('--dry-run'),
    intervalMin: number('INTERVAL_MINUTES', 0, { max: 1440 }),
    maxDeletesPerRun: number('MAX_DELETES_PER_RUN', 25),
    tokenStorePath: env.TOKEN_STORE === '' ? '' : text('TOKEN_STORE', 'data/tokens.json'),
    heartbeatPath: env.HEARTBEAT_FILE === '' ? '' : text('HEARTBEAT_FILE', 'data/heartbeat'),
    logLevel: oneOf('LOG_LEVEL', LOG_LEVELS, 'info'),
    httpRetries: number('HTTP_RETRIES', 4, { max: 10 }),
  };

  if (errors.length) {
    throw new Error(`Invalid configuration:\n  - ${errors.join('\n  - ')}`);
  }
  return cfg;
}
