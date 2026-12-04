# Tsuneni's Testnet indexer. Build from the repo root: docker build -f apps/indexer/Dockerfile .
# Ponder loads ponder.config.ts and the handlers itself (its own production launcher, `ponder start`), so the image
# carries the source and production dependencies; there is no separate compile step.
FROM node:22.21-alpine AS deps
WORKDIR /repo
RUN npm install --global pnpm@11.24.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/indexer/package.json apps/indexer/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --prod --filter "@tsuneni/indexer..."

FROM node:22.21-alpine
# STALL_RESTART_MINUTES: src/api/watchdog.ts shuts Ponder down when a chain's indexed block stops that far behind its
# head, and the container's restart policy (unless-stopped) starts it again. 0 turns it off.
ENV NODE_ENV=production \
    NODE_OPTIONS=--max-old-space-size=768 \
    BASELINE_JSON=/repo/packages/shared/latency/testnet-baseline.json \
    STALL_RESTART_MINUTES=5
WORKDIR /repo/apps/indexer
COPY --from=deps /repo/node_modules /repo/node_modules
COPY --from=deps /repo/apps/indexer/node_modules ./node_modules
COPY packages/shared/latency/testnet-baseline.json /repo/packages/shared/latency/
# @tsuneni/shared (the v4 math) is TypeScript source, loaded by Ponder's own loader like the handlers
COPY --from=deps /repo/packages/shared/node_modules /repo/packages/shared/node_modules
COPY packages/shared/package.json /repo/packages/shared/
COPY packages/shared/src /repo/packages/shared/src
COPY packages/shared/addresses /repo/packages/shared/addresses
# Ponder's start runs codegen (rewrites ponder-env.d.ts, writes generated/ and .ponder/), so the app is node's.
COPY --chown=node:node apps/indexer/package.json apps/indexer/tsconfig.json apps/indexer/ponder-env.d.ts apps/indexer/ponder.config.ts apps/indexer/ponder.schema.ts ./
COPY --chown=node:node apps/indexer/abis ./abis
COPY --chown=node:node apps/indexer/src ./src
RUN chown node:node /repo/apps/indexer
USER node
EXPOSE 42069
# One database schema per deployed commit (Coolify sets SOURCE_COMMIT at runtime; Ponder caps names at 45 characters,
# so the first 12 of the hash): a restart resumes the same schema; a new deploy backfills its own (from the shared RPC
# cache) and moves the mode's views (tsuneni_testnet or tsuneni_mainnet, from PONDER_MODE) to it once ready.
CMD ["sh", "-c", "exec ./node_modules/.bin/ponder start --schema \"tsuneni_$(printf %.12s \"${SOURCE_COMMIT:-local}\")\" --views-schema \"tsuneni_${PONDER_MODE:-testnet}\" --port \"${PORT:-42069}\""]
