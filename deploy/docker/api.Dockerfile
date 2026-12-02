# KL Residencies API (NestJS). Build from the repo root:
#   docker build -f deploy/docker/api.Dockerfile -t kl-hostel-api .
# Runs as the unprivileged "node" user on API_PORT 4000; health: GET /api/healthz
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /src
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/db/package.json packages/db/
COPY apps/api/package.json apps/api/
COPY apps/web-vite/package.json apps/web-vite/
RUN pnpm install --frozen-lockfile --filter "@klu/api..."
COPY packages/db packages/db
COPY apps/api apps/api
RUN pnpm --filter @klu/db build && pnpm --filter @klu/api build
# keep production dependencies only: build tools (esbuild, vite, tsc, drizzle-kit ...) never ship
RUN rm -rf node_modules packages/db/node_modules apps/api/node_modules apps/web-vite/node_modules \
 && pnpm install --frozen-lockfile --prod --offline --filter "@klu/api..."

FROM node:22-alpine
# Latest Alpine security fixes; npm/corepack/yarn are not needed at run time (the API starts with node), so they are
# removed and their bundled packages cannot fail the image scan.
RUN apk upgrade --no-cache && apk add --no-cache tini   && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg
ENV NODE_ENV=production API_PORT=4000 TESSDATA_DIR=/tmp/tessdata
# same paths as the build stage: pnpm's node_modules are symlinks into /src/node_modules/.pnpm
COPY --from=build --chown=node:node /src/node_modules /src/node_modules
COPY --from=build --chown=node:node /src/packages/db /src/packages/db
COPY --from=build --chown=node:node /src/apps/api/package.json /src/apps/api/package.json
COPY --from=build --chown=node:node /src/apps/api/node_modules /src/apps/api/node_modules
COPY --from=build --chown=node:node /src/apps/api/dist /src/apps/api/dist
WORKDIR /src/apps/api
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:4000/api/healthz || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "--enable-source-maps", "dist/main.js"]
