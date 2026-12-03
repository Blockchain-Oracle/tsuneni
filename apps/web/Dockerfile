# Tsuneni's web app. Build from the repo root: docker build -f apps/web/Dockerfile .
# Public build-time values (NEXT_PUBLIC_*) are baked into the client bundle; nothing secret goes here.
FROM node:22.21-alpine AS deps
WORKDIR /repo
RUN npm install --global pnpm@11.24.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter "@tsuneni/web..."

FROM deps AS build
COPY packages/shared packages/shared
COPY apps/web apps/web
ARG NEXT_PUBLIC_INDEXER_URL
ARG NEXT_PUBLIC_WC_PROJECT_ID
# the mode is chosen at build time: one image per mode (testnet when unset)
ARG NEXT_PUBLIC_MODE
ARG NEXT_PUBLIC_OTHER_MODE_URL
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_INDEXER_URL=$NEXT_PUBLIC_INDEXER_URL \
    NEXT_PUBLIC_WC_PROJECT_ID=$NEXT_PUBLIC_WC_PROJECT_ID \
    NEXT_PUBLIC_MODE=$NEXT_PUBLIC_MODE \
    NEXT_PUBLIC_OTHER_MODE_URL=$NEXT_PUBLIC_OTHER_MODE_URL
RUN pnpm --filter @tsuneni/web build

FROM node:22.21-alpine
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
