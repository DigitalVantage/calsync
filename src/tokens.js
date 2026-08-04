/**
 * Access token provider for a single OAuth provider.
 *
 * Two things a naive version does not do:
 *
 * 1. Caching. An access token lives about an hour, and a run looping every five
 *    minutes would refresh it twelve times more often than necessary.
 *
 * 2. Refresh token rotation. Microsoft returns a new refresh token on every
 *    refresh; stubbornly reusing the original one makes authorization expire
 *    after an idle period and forces a fresh bootstrap. The new token goes into
 *    the store, and when the store rejects it we fall back to the one from .env,
 *    because old tokens stay valid in parallel.
 */

const noopLog = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };

/** A token error is usually a configuration error - the message should say so. */
function explain(name, err) {
  const code = typeof err.body === 'object' ? err.body?.error : undefined;
  if (code === 'invalid_grant') {
    return new Error(
      `${name}: refresh token rejected (invalid_grant). The token expired or was revoked - run the OAuth bootstrap again.`,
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
      log.warn(`${name}: stored refresh token rejected (${err.message}). Falling back to the configured one.`);
      current = refreshToken;
      data = await redeem(current).catch((e) => {
        throw explain(name, e);
      });
    }

    if (!data?.access_token) {
      throw new Error(`${name}: token endpoint response carried no access_token`);
    }

    access = data.access_token;
    const ttlSec = Number(data.expires_in) || 3600;
    expiresAt = now() + Math.max(60, ttlSec - 60) * 1000;

    if (data.refresh_token && data.refresh_token !== current) {
      current = data.refresh_token;
      store.set(storeKey, current);
      log.debug(`${name}: refresh token rotated`);
    }

    return access;
  };
}
