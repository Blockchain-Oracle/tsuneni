#!/bin/sh
# Runs scripts/open-position.ts against the Mainnet book, with the app's "@/" imports resolved (see that file).
cd "$(dirname "$0")/.." || exit 1
NEXT_PUBLIC_MODE=mainnet JITI_ALIAS="{\"@\":\"$PWD/src\"}" exec ./node_modules/.bin/jiti scripts/open-position.ts
