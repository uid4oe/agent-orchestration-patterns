FROM node:22-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./

COPY packages/core/package.json packages/core/
COPY server/package.json server/
COPY frontend/package.json frontend/
COPY patterns/router/package.json patterns/router/
COPY patterns/pipeline/package.json patterns/pipeline/
COPY patterns/supervisor/package.json patterns/supervisor/
COPY patterns/debate/package.json patterns/debate/
COPY patterns/swarm/package.json patterns/swarm/
COPY patterns/map-reduce/package.json patterns/map-reduce/
COPY patterns/reflection/package.json patterns/reflection/

RUN npm ci --workspace=server --include-workspace-root

COPY packages/core/ packages/core/
COPY server/ server/
COPY patterns/ patterns/
COPY tsconfig.base.json tsconfig.json ./

RUN npm run build:server

FROM node:22-slim

LABEL org.opencontainers.image.source=https://github.com/uid4oe/agent-orchestration-patterns
LABEL org.opencontainers.image.description="Agent Orchestration Patterns - Server"

ENV NODE_ENV=production

RUN groupadd --system app && useradd --system --gid app app

WORKDIR /app

COPY package.json package-lock.json ./

COPY packages/core/package.json packages/core/
COPY server/package.json server/
COPY frontend/package.json frontend/
COPY patterns/router/package.json patterns/router/
COPY patterns/pipeline/package.json patterns/pipeline/
COPY patterns/supervisor/package.json patterns/supervisor/
COPY patterns/debate/package.json patterns/debate/
COPY patterns/swarm/package.json patterns/swarm/
COPY patterns/map-reduce/package.json patterns/map-reduce/
COPY patterns/reflection/package.json patterns/reflection/

RUN npm ci --omit=dev --workspace=server --include-workspace-root \
  && rm -rf frontend

COPY --from=build --chown=app:app /app/packages/core/dist ./packages/core/dist
COPY --from=build --chown=app:app /app/server/dist ./server/dist

COPY --from=build --chown=app:app /app/patterns/router/dist ./patterns/router/dist
COPY --from=build --chown=app:app /app/patterns/pipeline/dist ./patterns/pipeline/dist
COPY --from=build --chown=app:app /app/patterns/supervisor/dist ./patterns/supervisor/dist
COPY --from=build --chown=app:app /app/patterns/debate/dist ./patterns/debate/dist
COPY --from=build --chown=app:app /app/patterns/swarm/dist ./patterns/swarm/dist
COPY --from=build --chown=app:app /app/patterns/map-reduce/dist ./patterns/map-reduce/dist
COPY --from=build --chown=app:app /app/patterns/reflection/dist ./patterns/reflection/dist

COPY --from=build --chown=app:app /app/patterns/router/src/eval ./patterns/router/src/eval
COPY --from=build --chown=app:app /app/patterns/pipeline/src/eval ./patterns/pipeline/src/eval
COPY --from=build --chown=app:app /app/patterns/supervisor/src/eval ./patterns/supervisor/src/eval
COPY --from=build --chown=app:app /app/patterns/debate/src/eval ./patterns/debate/src/eval
COPY --from=build --chown=app:app /app/patterns/swarm/src/eval ./patterns/swarm/src/eval
COPY --from=build --chown=app:app /app/patterns/map-reduce/src/eval ./patterns/map-reduce/src/eval
COPY --from=build --chown=app:app /app/patterns/reflection/src/eval ./patterns/reflection/src/eval

USER app

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "const port = process.env.SERVER_PORT?.trim() || process.env.PORT?.trim() || 3001; fetch('http://127.0.0.1:' + port + '/api/health').then((r) => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1))"

CMD ["node", "server/dist/index.js"]
