/**
 * A small, forgiving JSON store on disk. It holds rotated refresh tokens and
 * nothing else - the sync itself stays stateless.
 *
 * Every write may fail (read-only volume, missing permissions) and that is not
 * a reason to abort a run: without the write it behaves exactly like the
 * stateless version, except the token will eventually need a manual refresh.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const noopLog = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };

export function createStore(path, log = noopLog) {
  if (!path) return { get: () => undefined, set: () => false };

  let cache = null;
  let warned = false;

  const load = () => {
    if (cache) return cache;
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'));
      cache = parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      if (e.code !== 'ENOENT') {
        log.warn(`Cannot read ${path} (${e.message}) - starting with empty state`);
      }
      cache = {};
    }
    return cache;
  };

  return {
    get(key) {
      return load()[key];
    },

    set(key, value) {
      const data = load();
      if (data[key] === value) return true;
      data[key] = value;
      try {
        mkdirSync(dirname(path), { recursive: true });
        // Write through a temporary file: an interrupted container must not
        // leave truncated JSON behind, which would block the next start.
        const tmp = `${path}.tmp`;
        writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
        renameSync(tmp, path);
        return true;
      } catch (e) {
        if (!warned) {
          warned = true;
          log.warn(`Cannot write ${path} (${e.message}). Token rotation will not persist.`);
        }
        return false;
      }
    },
  };
}
