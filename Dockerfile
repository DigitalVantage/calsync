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

# Drop the package managers. calsync has no dependencies, so nothing here ever
# runs `npm install` - the entrypoint and the healthcheck both invoke `node`
# directly. What npm does bring is its own bundled dependency tree, and that is
# where every vulnerability reported against this image came from: tar,
# brace-expansion, ip-address, undici. Removing it takes the scan from one
# critical and six high findings to zero.
#
# Note this does not shrink the image - layers are additive, so the files remain
# in the base layer and are merely masked here. What it buys is that they are
# absent from the running container: no package manager to reach for should
# anything ever get code execution inside it.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
    /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-v*

COPY package.json LICENSE ./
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
