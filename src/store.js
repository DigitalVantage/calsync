/**
 * Maly, tolerancyjny magazyn JSON na dysku. Trzyma wylacznie zrotowane refresh
 * tokeny - synchronizacja sama pozostaje bezstanowa.
 *
 * Kazda operacja zapisu moze sie nie udac (wolumen tylko do odczytu, brak
 * uprawnien) i to nie jest powod do przerwania przebiegu: bez zapisu dziala
 * dokladnie tak jak wersja bezstanowa, tylko token trzeba bedzie kiedys odnowic
 * recznie.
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
        log.warn(`Nie moge odczytac ${path} (${e.message}) - startuje z pustym stanem`);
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
        // Zapis przez plik tymczasowy: przerwany kontener nie zostawia
        // obcietego JSON-a, ktory zablokowalby start.
        const tmp = `${path}.tmp`;
        writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
        renameSync(tmp, path);
        return true;
      } catch (e) {
        if (!warned) {
          warned = true;
          log.warn(`Nie moge zapisac ${path} (${e.message}). Rotacja tokenow nie bedzie trwala.`);
        }
        return false;
      }
    },
  };
}
