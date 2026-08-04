#!/usr/bin/env node
/**
 * Healthcheck kontenera: czy ostatni przebieg zakonczyl sie na tyle niedawno,
 * ze petla na pewno zyje. W trybie jednorazowym (INTERVAL_MINUTES=0) nie ma
 * czego pilnowac - kontener ma sie zakonczyc.
 */

import { readFileSync } from 'node:fs';

const file = process.env.HEARTBEAT_FILE || 'data/heartbeat';
const intervalMin = Number(process.env.INTERVAL_MINUTES ?? 0);

if (!(intervalMin > 0)) process.exit(0);

// Tolerujemy dwa nieudane przebiegi - przy chwilowej awarii API kontener nie
// powinien od razu isc do restartu.
const maxAgeMs = intervalMin * 60_000 * 3 + 120_000;

try {
  const stamp = Number(readFileSync(file, 'utf8').trim());
  const ageMs = Date.now() - stamp;
  if (!Number.isFinite(stamp) || ageMs > maxAgeMs) {
    console.error(`Ostatni przebieg sprzed ${Math.round(ageMs / 1000)}s (limit ${Math.round(maxAgeMs / 1000)}s)`);
    process.exit(1);
  }
  process.exit(0);
} catch (e) {
  console.error(`Brak sladu przebiegu w ${file}: ${e.message}`);
  process.exit(1);
}
