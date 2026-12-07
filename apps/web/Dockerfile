# syntax=docker/dockerfile:1
# Next.js web server (BFF) from the standalone build. Build context = repository root:
#   docker build -f apps/web/Dockerfile .
# CI builds it for linux/amd64 and linux/arm64 and pushes it to GHCR (.github/workflows/deploy.yml).
# Base image pinned by digest (multi-arch index), bumped by Dependabot; pnpm pinned by hash in
# package.json (packageManager), which corepack checks.
# Note: next/font/google downloads the font during the build, so the build needs internet
# (Phát sinh T3.9/T4.1: switch to next/font/local in T7.4).

FROM node:26.14.0-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS build
RUN corepack enable
WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT_STANDALONE=1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/telemetry/package.json packages/telemetry/
RUN pnpm install --frozen-lockfile --filter web...
COPY packages/contracts packages/contracts
COPY packages/telemetry packages/telemetry
COPY apps/web apps/web
RUN pnpm --filter contracts --filter telemetry build && pnpm --filter web build

FROM node:26.14.0-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
# server.js plus only the node_modules Next traced. Static assets are not part of standalone.
# apps/web has no public/ folder today; if one is added (favicon, robots.txt), copy it here too:
#   COPY --from=build /repo/apps/web/public ./apps/web/public
COPY --from=build --chown=root:root /repo/apps/web/.next/standalone ./
COPY --from=build --chown=root:root /repo/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
