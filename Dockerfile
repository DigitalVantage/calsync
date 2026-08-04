FROM node:24-alpine

# TOKEN_STORE defaults to a path relative to WORKDIR, so it lands in /app/data
# on its own and persists across restarts, which is the point of it.
#
# The heartbeat is moved off that volume deliberately. It is evidence about the
# currently running loop, and a file surviving a restart would let a fresh
# container inherit its predecessor's proof of life - reporting healthy before
# it has completed a single pass. Keeping it in /tmp also means the healthcheck
# measures whether the loop is alive rather than whether a mounted volume
# happens to be writable.
ENV NODE_ENV=production \
    INTERVAL_MINUTES=5 \
    HEARTBEAT_FILE=/tmp/calsync-heartbeat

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
