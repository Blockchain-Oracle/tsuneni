# Tsuneni's Telegram messenger. Build from the repo root: docker build -f apps/bot/Dockerfile .
# Node 22 runs the TypeScript directly (type stripping); long polling, so nothing inbound but /health.
FROM node:22.21-alpine AS deps
WORKDIR /repo
RUN npm install --global pnpm@11.24.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/bot/package.json apps/bot/
RUN pnpm install --frozen-lockfile --prod --filter "@tsuneni/bot..."

FROM node:22.21-alpine
ENV NODE_ENV=production
WORKDIR /repo/apps/bot
COPY --from=deps /repo/node_modules /repo/node_modules
COPY --from=deps /repo/apps/bot/node_modules ./node_modules
COPY apps/bot/package.json ./
COPY apps/bot/src ./src
# the one shared file the pictures import (a wallet's picture, as the app draws it)
COPY packages/shared/src/board.ts /repo/packages/shared/src/board.ts
# the address books: which chains (and the hedge) are live, for Help's "Runs on" and the hero line (words.ts)
COPY packages/shared/addresses/testnet.json packages/shared/addresses/mainnet.json /repo/packages/shared/addresses/
COPY apps/bot/assets ./assets
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:${PORT:-3000}/health >/dev/null || exit 1
CMD ["node", "src/index.ts"]
