#!/usr/bin/env node
/**
 * Container healthcheck: did the last pass finish recently enough that the loop
 * is certainly alive? In single-pass mode (INTERVAL_MINUTES=0) there is nothing
 * to watch - the container is supposed to exit.
 */

import { readFileSync } from 'node:fs';

const file = process.env.HEARTBEAT_FILE || 'data/heartbeat';
const intervalMin = Number(process.env.INTERVAL_MINUTES ?? 0);

if (!(intervalMin > 0)) process.exit(0);

// Two failed passes are tolerated - a brief API outage should not send the
// container straight into a restart.
const maxAgeMs = intervalMin * 60_000 * 3 + 120_000;

try {
  const stamp = Number(readFileSync(file, 'utf8').trim());
  const ageMs = Date.now() - stamp;
  if (!Number.isFinite(stamp) || ageMs > maxAgeMs) {
    console.error(`Last pass was ${Math.round(ageMs / 1000)}s ago (limit ${Math.round(maxAgeMs / 1000)}s)`);
    process.exit(1);
  }
  process.exit(0);
} catch (e) {
  console.error(`No pass trace in ${file}: ${e.message}`);
  process.exit(1);
}
