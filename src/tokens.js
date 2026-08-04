/**
 * Dostawca access tokenow dla jednego dostawcy OAuth.
 *
 * Dwie rzeczy, ktorych naiwna wersja nie robi:
 *
 * 1. Cache. Access token zyje okolo godziny, a przebieg w petli co 5 minut
 *    odswiezalby go 12 razy czesciej, niz trzeba.
 *
 * 2. Rotacja refresh tokena. Microsoft przy kazdym odswiezeniu zwraca nowy
 *    refresh token; jesli uporczywie uzywac pierwotnego, autoryzacja wygasa
 *    po okresie bezczynnosci i trzeba przejsc bootstrap od nowa. Nowy token
 *    laduje w magazynie, a gdy magazyn go odrzuci - wracamy do tego z .env,
 *    bo stare tokeny pozostaja wazne rownolegle.
 */

const noopLog = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };

/** Blad tokenu jest zwykle bledem konfiguracji - komunikat ma to mowic wprost. */
function explain(name, err) {
  const code = typeof err.body === 'object' ? err.body?.error : undefined;
  if (code === 'invalid_grant') {
    return new Error(
      `${name}: refresh token odrzucony (invalid_grant). Token wygasl albo zostal cofniety - uruchom ponownie bootstrap OAuth.`,
      { cause: err },
    );
  }
  return err;
}

export function createTokenProvider({
  name,
  tokenUrl,
  params,
  refreshToken,
  http,
  store = { get: () => undefined, set: () => false },
  log = noopLog,
  now = () => Date.now(),
}) {
  const storeKey = `${name}.refresh_token`;
  let current = store.get(storeKey) || refreshToken;
  let access = null;
  let expiresAt = 0;

  const redeem = (token) =>
    http.form(tokenUrl, { ...params, refresh_token: token, grant_type: 'refresh_token' });

  return async function getAccessToken() {
    if (access && now() < expiresAt) return access;

    let data;
    try {
      data = await redeem(current);
    } catch (err) {
      if (current === refreshToken) throw explain(name, err);
      log.warn(`${name}: zapisany refresh token odrzucony (${err.message}). Wracam do tokenu z konfiguracji.`);
      current = refreshToken;
      data = await redeem(current).catch((e) => {
        throw explain(name, e);
      });
    }

    if (!data?.access_token) {
      throw new Error(`${name}: odpowiedz endpointu tokenow bez access_token`);
    }

    access = data.access_token;
    const ttlSec = Number(data.expires_in) || 3600;
    expiresAt = now() + Math.max(60, ttlSec - 60) * 1000;

    if (data.refresh_token && data.refresh_token !== current) {
      current = data.refresh_token;
      store.set(storeKey, current);
      log.debug(`${name}: refresh token zrotowany`);
    }

    return access;
  };
}
