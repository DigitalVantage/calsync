FROM node:24-alpine

# Domyslne sciezki TOKEN_STORE i HEARTBEAT_FILE sa wzgledne wobec WORKDIR,
# wiec same trafiaja do /app/data - nie trzeba ich tu powtarzac.
ENV NODE_ENV=production \
    INTERVAL_MINUTES=5

WORKDIR /app

COPY package.json ./
COPY src ./src
COPY bin ./bin

# Wolumen na zrotowane refresh tokeny - bez niego autoryzacja wygasa po
# okresie bezczynnosci i trzeba powtarzac bootstrap OAuth.
RUN mkdir -p /app/data && chown -R node:node /app
VOLUME ["/app/data"]

USER node

HEALTHCHECK --interval=60s --timeout=5s --start-period=120s --retries=3 \
  CMD ["node", "bin/healthcheck.js"]

CMD ["node", "bin/calsync.js"]
