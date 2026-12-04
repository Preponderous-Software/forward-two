# Forward Two multiplayer service. Build from the repo root (the server shares
# the ghost codec in web/src/net/ghost.js):
#   docker build -f server/Dockerfile -t forward-two-server .
#   docker run -p 8790:8790 -v f2data:/data forward-two-server
FROM node:22-alpine
ENV NODE_ENV=production PORT=8790 F2_DATA=/data
WORKDIR /app
COPY package.json ./
COPY server/ ./server/
COPY web/src/net/ghost.js ./web/src/net/ghost.js
# The play-stats schema (POST /api/river-log) is shared with the game.
COPY web/src/net/insight-schema.js ./web/src/net/insight-schema.js
# The race courses' gates are rebuilt from the world seed (rivers only).
COPY web/src/world/ ./web/src/world/
COPY web/src/game/courses.js ./web/src/game/courses.js
# Co-op: fish species and dishes, to check gifts and shared meals (0.5.0).
COPY web/src/game/fishing.js ./web/src/game/fishing.js
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8790
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8790/healthz >/dev/null || exit 1
CMD ["node", "server/main.js"]
