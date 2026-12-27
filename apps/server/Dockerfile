# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
# The one image: the server, with the built web app it serves, on one port. Build context: the repository root (see
# package.json "docker:build", or docker-compose.yml).
ARG NODE_IMAGE=node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
ARG PNPM_VERSION=12.21.0
ARG TURBO_VERSION=2.11.13

# ------ pnpm: shared by the stages below (npm/npx refuse the repo's pnpm-only devEngines) ------
FROM ${NODE_IMAGE} AS pnpm
ARG PNPM_VERSION
ENV CI=true HUSKY=0 TURBO_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@${PNPM_VERSION}

# ------ prune: only the server and the workspace packages it depends on (the domain, the web app) ------
FROM pnpm AS prune
ARG TURBO_VERSION
WORKDIR /repo
COPY . .
RUN pnpm dlx turbo@${TURBO_VERSION} prune @psst/server --docker

# ------ build, then deploy: production dependencies only, workspace packages injected ------
FROM pnpm AS build
# No compiler: better-sqlite3 ships prebuilt Node-API binaries for every platform, musl included.
WORKDIR /repo
COPY --from=prune /repo/out/json/ ./
# Sources aren't here yet, so skip prepare hooks; the build runs what it needs.
RUN PACKAGED=true pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ ./
RUN pnpm exec turbo run build --filter=@psst/server \
 && pnpm --filter=@psst/server deploy --prod /prod/server

# ------ runtime: dist/, the web app and production dependencies only; non-root; state lives in PostgreSQL ------
FROM ${NODE_IMAGE} AS runtime
# The server runs on node alone: without npm, its own dependencies (and their vulnerabilities) aren't in the image.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /prod/server/package.json ./
COPY --from=build --chown=node:node /prod/server/node_modules ./node_modules
COPY --from=build --chown=node:node /prod/server/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
