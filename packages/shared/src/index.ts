// Shared across the web app, indexer and scripts: chains per mode, address books, constants.
// Address books are written by the Foundry deploy scripts (packages/shared/addresses/<mode>.json).
export { chains, reactiveMainnet, type Mode } from "./chains";
export { indexers } from "./indexers";
export * from "./v4math";
export { boardFigure, MARK_COLOURS, MARK_SHAPES, tiedRanks, walletMark, walletPicture } from "./board";
