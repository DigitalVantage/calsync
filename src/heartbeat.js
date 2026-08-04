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
  let warned = false;

  return function touch() {
    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, `${now()}\n`);
      return true;
    } catch (e) {
      // Warn rather than debug: an unwritable path leaves the healthcheck with
      // no evidence, so the container gets restarted or rolled back while the
      // sync itself is working fine. That is a confusing failure to debug from
      // the healthcheck's side alone. Once, not on every pass of a 5-minute loop.
      if (!warned) {
        warned = true;
        log.warn(
          `Cannot write ${path} (${e.message}). The container healthcheck reads this file and will report the container as unhealthy.`,
        );
      }
      return false;
    }
  };
}
