/**
 * Minimalny logger z poziomami. Bez zaleznosci, bez formatowania JSON -
 * logi i tak laduja w `docker logs`, gdzie liczy sie czytelnosc.
 */

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

export function createLogger({ level = 'info', sink = console, clock = () => new Date() } = {}) {
  const max = LEVELS[level] ?? LEVELS.info;

  const emit = (name, args) => {
    if (LEVELS[name] > max) return;
    const ts = clock().toISOString().replace('T', ' ').slice(0, 19);
    const out = LEVELS[name] <= LEVELS.warn ? sink.error : sink.log;
    out(`${ts} ${name.toUpperCase().padEnd(5)}`, ...args);
  };

  return {
    error: (...a) => emit('error', a),
    warn: (...a) => emit('warn', a),
    info: (...a) => emit('info', a),
    debug: (...a) => emit('debug', a),
  };
}
