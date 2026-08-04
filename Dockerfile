FROM node:24-alpine

# The default TOKEN_STORE and HEARTBEAT_FILE paths are relative to WORKDIR, so
# they land in /app/data on their own - no need to repeat them here.
ENV NODE_ENV=production \
    INTERVAL_MINUTES=5

WORKDIR /app

COPY package.json ./
COPY src ./src
COPY bin ./bin

# Volume for rotated refresh tokens - without it authorization expires after an
# idle period and the OAuth bootstrap has to be repeated.
RUN mkdir -p /app/data && chown -R node:node /app
VOLUME ["/app/data"]

USER node

# The first pass writes the heartbeat about a second after start, and the check
# itself runs in ~120ms. A two-minute start period only delayed every deployment
# by two minutes before anything was even asked. Retries still cover a slow first
# pass, e.g. one that hits API throttling.
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "bin/healthcheck.js"]

CMD ["node", "bin/calsync.js"]
