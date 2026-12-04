// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";

/// @title Shared shapes of follows, for the CopyExecutor (each action chain) and the Copier (Reactive)
/// @notice A follow copies one wallet (the leader) into the follower's own wallet: its positions (`COPY_LP`, same
///         chain) or its swaps (`COPY_SWAP`, this chain or the other), in one pool the follower chose, sized to the
///         follower's caps. Words as in the Executor's rules: the trigger is `Kinds.LEADER`, the action
///         `Kinds.COPY_LP` or `Kinds.COPY_SWAP`.
library Copy {
    // which trades a swap follow copies
    uint8 internal constant BOTH = 0;
    uint8 internal constant SELLS_0 = 1; // only trades that sell currency0 (buy currency1)
    uint8 internal constant SELLS_1 = 2; // only trades that sell currency1 (buy currency0)

    // protection armed on each copy, as the follower's own Executor rules
    uint8 internal constant PROTECT_NONE = 0;
    uint8 internal constant PROTECT_KEEP = 1; // positions: Keep in range
    uint8 internal constant PROTECT_EXIT = 2; // an exit (positions) or a sale of what was bought (swaps), whichever side comes first

    uint16 internal constant DEFAULT_MAX_PER_DAY = 24;
}

/// @notice A follow as both contracts see it. Emitted whole in `FollowSaved`, so the Copier's mirror is exact.
struct FollowView {
    uint32 version;
    uint8 action; // Kinds.COPY_LP or Kinds.COPY_SWAP
    uint8 status; // Kinds.ACTIVE, PAUSED or DELETED
    uint8 side; // swaps: Copy.BOTH, SELLS_0 or SELLS_1
    uint8 payout; // positions: what closing a copy pays out (Kinds.PAY_*)
    uint16 slippageBps;
    uint16 shareBps; // swaps: the share of the leader's size (10,000 = the same size); positions: the most of the
    // leader's liquidity a copy takes (0 = the same as the leader's)
    uint16 maxPerDay; // copies a day
    uint32 interval; // swaps: the least time between two copies (0 = none)
    uint48 expiresAt; // 0 = never
    int24 maxDrift; // swaps: ticks between the leader's fill and this pool's price; positions: ticks past the leader's range
    uint64 sourceChainId; // where the leader trades
    address leader;
    bytes32 pool; // the pool copies land in, on this chain
    uint128 cap0; // the most of currency0 one copy puts in
    uint128 cap1; // the most of currency1 one copy puts in
    uint128 dayCap0; // swaps: the most of currency0 sold a day (0 = no cap beyond each copy's)
    uint128 dayCap1;
    uint8 protect; // Copy.PROTECT_*
    int24 belowTicks; // PROTECT_EXIT: this far below the copy's price (0 = no lower side)
    int24 aboveTicks; // PROTECT_EXIT: this far above (0 = no upper side)
    uint128 minValue0; // positions: the least a copy must be worth, in currency0 at the pool's price (0 = any).
    // Anyone can mint a position to any wallet: a gift smaller than this costs the giver, and copies nothing
}

struct FollowInput {
    uint8 action;
    uint8 side;
    uint8 payout;
    uint16 slippageBps;
    uint16 shareBps;
    uint16 maxPerDay; // 0 = Copy.DEFAULT_MAX_PER_DAY
    uint32 interval;
    uint48 expiresAt;
    int24 maxDrift;
    uint64 sourceChainId; // 0 = this chain
    address leader;
    PoolKey pool;
    uint128 cap0;
    uint128 cap1;
    uint128 dayCap0;
    uint128 dayCap1;
    uint8 protect;
    int24 belowTicks;
    int24 aboveTicks;
    uint128 minValue0;
}

struct Follow {
    address owner;
    uint16 doneToday;
    uint32 day;
    uint48 lastAt;
    uint128 spent0; // swaps: sold today
    uint128 spent1;
    FollowView v;
}

/// @notice The Copier mirrors follows from this one event. `seq` orders events, so a late one never overwrites a
///         newer state.
event FollowSaved(uint256 indexed followId, address indexed owner, address indexed leader, uint64 seq, FollowView follow);
/// @notice One copy's outcome (status and reason as in `Ack`). `eventKey` names the leader's event (its chain,
///         transaction and log); `tokenId` is the follower's position (opened or closed), `spent`/`got` the tokens a
///         swap copy sold and bought. The Copier sends the next queued copy on each one.
event CopyDone(
    uint256 indexed followId,
    bytes32 indexed eventKey,
    address indexed owner,
    uint8 status,
    uint8 reason,
    uint256 tokenId,
    uint256 spent,
    uint256 got
);
/// @notice A follower's copy of a leader's position, recorded so the leader's close closes it too.
event CopyOpened(uint256 indexed followId, uint256 indexed leaderTokenId, uint256 indexed tokenId);
