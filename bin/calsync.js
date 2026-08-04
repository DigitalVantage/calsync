#!/usr/bin/env node
/**
 * calsync - two-way sync between Google Calendar and Microsoft 365.
 *
 * This file owns the process lifecycle only: configuration, the loop, signals
 * and the exit code. Wiring lives in src/app.js, decisions in src/sync.js.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { createCalendars } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/log.js';
import { runOnce } from '../src/sync.js';

const EXIT_ERROR = 1;
const EXIT_BLOCKED = 2; // the pass succeeded, but the guard held back deletions

let cfg;
try {
  cfg = loadConfig(process.env, process.argv.slice(2));
} catch (e) {
  console.error(e.message);
  process.exit(EXIT_ERROR);
}

const log = createLogger({ level: cfg.logLevel });
const { google, graph } = createCalendars({ cfg, log });

/** Trace of the last pass - read by the container healthcheck. */
function touchHeartbeat() {
  if (!cfg.heartbeatPath) return;
  try {
    mkdirSync(dirname(cfg.heartbeatPath), { recursive: true });
    writeFileSync(cfg.heartbeatPath, `${Date.now()}\n`);
  } catch (e) {
    log.debug(`Cannot write ${cfg.heartbeatPath}: ${e.message}`);
  }
}

// Docker stops the container with SIGTERM. Being interrupted mid-pass does not
// corrupt state (the state lives in the markers), but we wait for the iteration
// to finish anyway.
let stopping = false;
let interrupt = null;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    if (stopping) process.exit(EXIT_ERROR); // a second signal = exit immediately
    stopping = true;
    log.info(`${signal} - finishing the current pass, then stopping.`);
    interrupt?.();
  });
}

const sleep = (ms) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    interrupt = () => {
      clearTimeout(timer);
      resolve();
    };
  });

function report(error) {
  log.error(error.message);
  if (error.cause) log.debug(`Cause: ${error.cause}`);
}

async function main() {
  if (cfg.dryRun) log.info('Dry run - nothing will be written on either side.');

  if (cfg.intervalMin <= 0) {
    const result = await runOnce({ google, graph, cfg, log });
    touchHeartbeat();
    return result.blocked.length ? EXIT_BLOCKED : 0;
  }

  log.info(`Continuous mode, one pass every ${cfg.intervalMin} min.`);
  while (!stopping) {
    try {
      await runOnce({ google, graph, cfg, log });
      touchHeartbeat();
    } catch (e) {
      // In the loop a single failure must not kill the container - the next pass
      // rebuilds the state from the markers and finishes the job.
      report(e);
    }
    if (stopping) break;
    await sleep(cfg.intervalMin * 60_000);
  }

  log.info('Stopped.');
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    report(e);
    process.exit(EXIT_ERROR);
  },
);
