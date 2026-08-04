/**
 * Trace of the last completed pass - the container healthcheck reads it to
 * decide whether the loop is still alive.
 *
 * A failed write never aborts a run: the sync is stateless and works perfectly
 * well without a heartbeat. What it does lose is the healthcheck's only
 * evidence, which is why the failure is worth reporting rather than swallowing.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const noopLog = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };

export function createHeartbeat(path, log = noopLog, now = () => Date.now()) {
  if (!path) return () => false;

  return function touch() {
    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, `${now()}\n`);
      return true;
    } catch (e) {
      log.debug(`Cannot write ${path}: ${e.message}`);
      return false;
    }
  };
}
