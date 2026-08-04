/**
 * Znacznik kopii - jedyny nosnik stanu w calym systemie.
 *
 * Kazda kopia ma w opisie `[dvsync1:<klucz-zrodla>:<hash-tresci>]`. Z tego
 * odtwarzany jest przy kazdym uruchomieniu pelny stan: co juz skopiowano,
 * co wymaga aktualizacji i co osierocono. Nie ma bazy ani pliku stanu -
 * kontener mozna skasowac albo przeniesc na inny host bez konsekwencji.
 *
 * Znacznik rozwiazuje tez problem petli: zdarzenie ze znacznikiem nigdy nie
 * jest kopiowane z powrotem.
 */

import crypto from 'node:crypto';

export const MARK = 'dvsync1';

const MARK_RE = new RegExp(`\\[${MARK}:([a-z0-9]+):([a-f0-9]+)\\]`, 'i');

/** Prefiks strony zrodlowej w kluczu - pozwala odroznic kopie wg kierunku. */
export const SIDE_PREFIX = { google: 'g', ms: 'm' };

export function makeMarker(key, hash) {
  return `[${MARK}:${key}:${hash}]`;
}

export function readMarker(text) {
  const m = String(text ?? '').match(MARK_RE);
  return m ? { key: m[1].toLowerCase(), hash: m[2].toLowerCase() } : null;
}

/**
 * Klucz zrodla - stabilny miedzy uruchomieniami i niezalezny od wewnetrznych ID.
 *
 * Start wchodzi do klucza celowo. Google (`singleEvents=true`) i Graph
 * (`calendarView`) zwracaja gotowe instancje serii cyklicznej, ale wszystkie
 * instancje dziela ten sam iCalUID. Bez startu cala seria zredukowalaby sie
 * do jednego klucza i przetrwalaby tylko jedna kopia.
 *
 * Konsekwencja: przesuniecie zdarzenia zmienia klucz, wiec kopia jest
 * kasowana i tworzona na nowo zamiast lata. Kopie nie niosa zadnej tresci,
 * wiec nic sie przy tym nie gubi.
 */
export function sourceKey(side, uid, startIso) {
  const prefix = SIDE_PREFIX[side];
  if (!prefix) throw new Error(`Nieznana strona zrodlowa: ${side}`);
  const h = crypto.createHash('sha1').update(`${uid}|${startIso}`).digest('hex');
  return prefix + h.slice(0, 16);
}

/** Zmiana hasha = kopia rozjechala sie ze zrodlem i wymaga aktualizacji. */
export function contentHash(title, start, end) {
  return crypto.createHash('sha1').update(`${title}|${start}|${end}`).digest('hex').slice(0, 10);
}
