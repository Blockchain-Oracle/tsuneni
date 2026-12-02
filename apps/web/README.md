# @tsuneni/web

The Tsuneni app (Next.js 16, App Router). Testnet reads the indexer at `NEXT_PUBLIC_INDEXER_URL` (default: the deployed
Testnet indexer in `packages/shared/src/indexers.ts`) and the chains directly.

- `pnpm --filter @tsuneni/web dev`: the app on http://localhost:3000.
- `pnpm --filter @tsuneni/web build`: a standalone production build (`apps/web/Dockerfile` builds the image).
- `/dev`: every component in its states.

The look: `context/design/` (DESIGN.md, look.md, components.md).
