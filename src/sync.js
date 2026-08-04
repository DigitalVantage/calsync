/**
 * Rdzen synchronizacji - nie wie nic o HTTP, tokenach ani o tym, ktora strona
 * jest Google, a ktora Microsoftem. Operuje na znormalizowanych zdarzeniach
 * i na adapterze kalendarza o ksztalcie:
 *
 *   { name, side, list(from, to), create(event, marker), patch(id, event, marker), remove(id) }
 *
 * Znormalizowane zdarzenie:
 *   { side, id, uid, title, start, end, allDay, busy, declined, marker }
 *   start/end: ISO instant dla zdarzen godzinowych, 'YYYY-MM-DD' dla calodniowych
 *   (koniec wylaczny, tak jak w obu API).
 */

import { SIDE_PREFIX, contentHash, makeMarker, sourceKey } from './marker.js';

const DAY_MS = 86_400_000;

/** Czy zdarzenie zrodlowe w ogole podlega kopiowaniu. */
export function isEligible(ev, cfg) {
  if (ev.marker) return false; // to juz jest kopia - nigdy nie kopiujemy kopii
  if (ev.declined) return false; // odrzucone zaproszenie nie blokuje terminu
  if (!ev.busy) return false; // "wolne" nie blokuje terminu
  if (ev.allDay && cfg.skipAllDay) return false;
  return true;
}

/**
 * Plan jednego kierunku. Czysta funkcja - nie wykonuje zadnych operacji,
 * wiec test moze sprawdzic decyzje bez dotykania sieci.
 */
export function planDirection({ srcEvents, dstEvents, srcSide, cfg }) {
  const prefix = SIDE_PREFIX[srcSide];
  if (!prefix) throw new Error(`Nieznana strona zrodlowa: ${srcSide}`);

  // Zdarzenia zrodlowe kwalifikujace sie do kopiowania, po kluczu zrodla.
  const wanted = new Map();
  for (const ev of srcEvents) {
    if (!isEligible(ev, cfg)) continue;
    wanted.set(sourceKey(srcSide, ev.uid, ev.start), ev);
  }

  // Kopie juz istniejace po stronie docelowej. Filtr po prefiksie: kopie
  // przeciwnego kierunku, ktore moga lezec na tym samym kalendarzu, nie sa
  // nasza sprawa w tym przebiegu.
  const existing = new Map();
  for (const ev of dstEvents) {
    if (ev.marker?.key.startsWith(prefix)) existing.set(ev.marker.key, ev);
  }

  // Natywne zdarzenia po stronie docelowej - gdy oba adresy sa zaproszone na
  // to samo spotkanie, iCalUID jest wspolny i kopia bylaby duplikatem.
  // Klucz zawiera start, bo caly cykl dzieli jeden UID.
  const native = new Set(
    dstEvents.filter((e) => !e.marker).map((e) => `${e.uid}|${e.start}`),
  );

  const creates = [];
  const updates = [];
  const keep = new Set();
  let skipped = 0;

  for (const [key, ev] of wanted) {
    if (native.has(`${ev.uid}|${ev.start}`)) {
      // Termin jest juz zablokowany natywnie. Kopia nie jest potrzebna, a
      // jesli zostala z wczesniejszego przebiegu - trafi nizej do kasowania.
      skipped++;
      continue;
    }
    keep.add(key);

    const title = cfg.copyTitles ? ev.title : cfg.busyTitle;
    const hash = contentHash(title, ev.start, ev.end);
    const marker = makeMarker(key, hash);
    const copy = existing.get(key);
    const event = { ...ev, title };

    if (!copy) creates.push({ key, event, marker });
    else if (copy.marker.hash !== hash) updates.push({ key, id: copy.id, event, marker });
  }

  // Kopie osierocone: zrodlo zniknelo, zostalo przesuniete, przestalo sie
  // kwalifikowac albo jest juz pokryte natywnym zdarzeniem.
  const deletes = [];
  for (const [key, copy] of existing) {
    if (!keep.has(key)) deletes.push(copy);
  }

  return { creates, updates, deletes, skipped };
}

/**
 * Bezpiecznik przed masowym kasowaniem. Blad tokenu, zly GOOGLE_CALENDAR_ID
 * albo pusta odpowiedz API wygladaja z perspektywy planu identycznie jak
 * "uzytkownik skasowal wszystko" - a odkrecanie tego recznie jest bolesne.
 *
 * Zwraca powod blokady albo null.
 */
export function guardDeletes(plan, { srcEventCount, maxDeletes }) {
  if (plan.deletes.length === 0) return null;
  if (maxDeletes === 0) return null; // jawna rezygnacja z bezpiecznika
  if (srcEventCount === 0) {
    return `zrodlo zwrocilo 0 zdarzen, a plan kasuje ${plan.deletes.length} kopii`;
  }
  if (plan.deletes.length > maxDeletes) {
    return `${plan.deletes.length} kopii do skasowania przekracza limit MAX_DELETES_PER_RUN=${maxDeletes}`;
  }
  return null;
}

const describe = (ev) => `${ev.start} ${ev.title}`;

/** Wykonanie planu w jedna strone. Zwraca liczniki operacji. */
export async function syncDirection({ label, srcEvents, dstEvents, srcSide, dest, cfg, log }) {
  const plan = planDirection({ srcEvents, dstEvents, srcSide, cfg });
  const stats = { created: 0, updated: 0, deleted: 0, skipped: plan.skipped, blocked: null };

  for (const { event, marker } of plan.creates) {
    log.info(`${label} + ${describe(event)}`);
    if (!cfg.dryRun) await dest.create(event, marker);
    stats.created++;
  }

  for (const { id, event, marker } of plan.updates) {
    log.info(`${label} ~ ${describe(event)}`);
    if (!cfg.dryRun) await dest.patch(id, event, marker);
    stats.updated++;
  }

  const blocked = guardDeletes(plan, {
    srcEventCount: srcEvents.length,
    maxDeletes: cfg.maxDeletesPerRun,
  });
  if (blocked) {
    stats.blocked = blocked;
    log.error(`${label} KASOWANIE WSTRZYMANE: ${blocked}.`);
    log.error(`${label} Sprawdz konfiguracje. Jesli to zmiana zamierzona, ustaw MAX_DELETES_PER_RUN wyzej albo 0.`);
    return stats;
  }

  for (const copy of plan.deletes) {
    log.info(`${label} - ${describe(copy)}`);
    if (!cfg.dryRun) await dest.remove(copy.id);
    stats.deleted++;
  }

  return stats;
}

const summary = (s) =>
  `utworzone ${s.created}, zmienione ${s.updated}, usuniete ${s.deleted}, pominiete ${s.skipped}`;

/**
 * Jeden pelny przebieg. Oba kalendarze czytane sa raz, na poczatku - kopie
 * tworzone w pierwszym kierunku nie sa widoczne w migawce drugiego, wiec nie
 * ma szansy na natychmiastowe odbicie.
 */
export async function runOnce({ google, graph, cfg, log, now = () => new Date() }) {
  const t = now();
  const from = new Date(t.getTime() - cfg.windowPastDays * DAY_MS);
  const to = new Date(t.getTime() + cfg.windowFutureDays * DAY_MS);

  const [gEvents, mEvents] = await Promise.all([google.list(from, to), graph.list(from, to)]);
  log.info(
    `Okno ${from.toISOString().slice(0, 10)}..${to.toISOString().slice(0, 10)} | ` +
      `Google: ${gEvents.length}, M365: ${mEvents.length}${cfg.dryRun ? ' [DRY RUN]' : ''}`,
  );

  const result = { g2o: null, o2g: null, blocked: [] };

  if (cfg.directions !== 'o2g') {
    result.g2o = await syncDirection({
      label: '[G->O]',
      srcEvents: gEvents,
      dstEvents: mEvents,
      srcSide: 'google',
      dest: graph,
      cfg,
      log,
    });
    log.info(`[G->O] ${summary(result.g2o)}`);
    if (result.g2o.blocked) result.blocked.push(`G->O: ${result.g2o.blocked}`);
  }

  if (cfg.directions !== 'g2o') {
    result.o2g = await syncDirection({
      label: '[O->G]',
      srcEvents: mEvents,
      dstEvents: gEvents,
      srcSide: 'ms',
      dest: google,
      cfg,
      log,
    });
    log.info(`[O->G] ${summary(result.o2g)}`);
    if (result.o2g.blocked) result.blocked.push(`O->G: ${result.o2g.blocked}`);
  }

  return result;
}
