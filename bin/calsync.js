#!/usr/bin/env node
/**
 * calsync - dwukierunkowa synchronizacja Google Calendar <-> Microsoft 365.
 *
 * Ten plik odpowiada wylacznie za cykl zycia procesu: konfiguracje, petle,
 * sygnaly i kod wyjscia. Okablowanie siedzi w src/app.js, decyzje w src/sync.js.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { createCalendars } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/log.js';
import { runOnce } from '../src/sync.js';

const EXIT_ERROR = 1;
const EXIT_BLOCKED = 2; // przebieg sie udal, ale bezpiecznik wstrzymal kasowanie

let cfg;
try {
  cfg = loadConfig(process.env, process.argv.slice(2));
} catch (e) {
  console.error(e.message);
  process.exit(EXIT_ERROR);
}

const log = createLogger({ level: cfg.logLevel });
const { google, graph } = createCalendars({ cfg, log });

/** Slad ostatniego przebiegu - czyta go healthcheck kontenera. */
function touchHeartbeat() {
  if (!cfg.heartbeatPath) return;
  try {
    mkdirSync(dirname(cfg.heartbeatPath), { recursive: true });
    writeFileSync(cfg.heartbeatPath, `${Date.now()}\n`);
  } catch (e) {
    log.debug(`Nie moge zapisac ${cfg.heartbeatPath}: ${e.message}`);
  }
}

// Docker zatrzymuje kontener przez SIGTERM. Przerwanie w polowie przebiegu nie
// psuje stanu (stan siedzi w znacznikach), ale czekamy na koniec iteracji.
let stopping = false;
let interrupt = null;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    if (stopping) process.exit(EXIT_ERROR); // drugi sygnal = wyjscie natychmiast
    stopping = true;
    log.info(`${signal} - koncze po biezacym przebiegu.`);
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
  if (error.cause) log.debug(`Przyczyna: ${error.cause}`);
}

async function main() {
  if (cfg.dryRun) log.info('Tryb probny - nic nie zostanie zapisane po zadnej stronie.');

  if (cfg.intervalMin <= 0) {
    const result = await runOnce({ google, graph, cfg, log });
    touchHeartbeat();
    return result.blocked.length ? EXIT_BLOCKED : 0;
  }

  log.info(`Tryb ciagly, przebieg co ${cfg.intervalMin} min.`);
  while (!stopping) {
    try {
      await runOnce({ google, graph, cfg, log });
      touchHeartbeat();
    } catch (e) {
      // W petli pojedynczy blad nie moze zabic kontenera - nastepny przebieg
      // odtworzy stan ze znacznikow i dokonczy robote.
      report(e);
    }
    if (stopping) break;
    await sleep(cfg.intervalMin * 60_000);
  }

  log.info('Zatrzymane.');
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    report(e);
    process.exit(EXIT_ERROR);
  },
);
