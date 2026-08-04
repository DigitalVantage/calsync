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

HEALTHCHECK --interval=60s --timeout=5s --start-period=120s --retries=3 \
  CMD ["node", "bin/healthcheck.js"]

CMD ["node", "bin/calsync.js"]
