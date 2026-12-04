// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {PositionInfo, PositionInfoLibrary} from "@uniswap/v4-periphery/src/libraries/PositionInfoLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {Kinds, Reasons, RuleInput, RuleView, Ctx, NoFill} from "../Types.sol";
import {Copy, FollowView, Follow, CopyOpened} from "../CopyTypes.sol";
import {PositionLib} from "./PositionLib.sol";

interface IRulesFor {
    function createFor(address owner, RuleInput[] calldata inputs) external returns (uint256[] memory ids);
    function getRule(uint256 ruleId)
        external
        view
        returns (address owner, uint16 doneToday, uint32 day, RuleView memory rule);
}

interface INft {
    function ownerOf(uint256 id) external view returns (address);
    function isApprovedForAll(address owner, address operator) external view returns (bool);
    function getApproved(uint256 id) external view returns (address);
}

interface ISwapStepCopy {
    function swapStep(PoolKey calldata key, bool zeroForOne, uint256 amountIn, uint16 slippageBps, uint256 minOut)
        external
        returns (uint256 spent, uint256 out);
}

/// @title The CopyExecutor's actions (external library: runs in its storage by delegatecall)
/// @notice Opening and closing a follower's copy of a leader's position, and a follower's share of a leader's
///         swap. Each hands back to the follower everything it took that the copy didn't use.
library CopyBook {
    using StateLibrary for *;
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using PositionInfoLibrary for PositionInfo;

    // ---------------------------------------------------------------- copying a position

    /// @notice Copies the leader's position into the follower's wallet: the same range, as much liquidity as the
    ///         follow's caps, the balances and the Permit2 allowances allow, and the follow's protection on it.
    function open(
        Follow storage f,
        mapping(bytes32 => uint256) storage copyOf,
        Ctx memory c,
        PoolKey memory key,
        uint256 followId,
        uint256 leaderTokenId,
        address executor
    ) external returns (uint8, uint8, uint256) {
        (uint8 why, int24 lower, int24 upper, uint128 most) = _leaderRange(f, c, key, leaderTokenId);
        if (why != 0) return (Kinds.SKIPPED, why, 0);
        uint256 id;
        int24 tick;
        (why, id, tick) = _mintCopy(f, c, key, lower, upper, most);
        if (why != 0) return (Kinds.SKIPPED, why, 0);
        bytes32 k = keccak256(abi.encode(followId, leaderTokenId));
        copyOf[k] = id;
        emit CopyOpened(followId, leaderTokenId, id);
        if (f.v.protect != Copy.PROTECT_NONE) {
            // the protection rule follows the copy through re-ranges: the close finds the copy through it
            copyOf[_ruleSlot(k)] = _protect(executor, f.owner, f.v, key, id, tick, address(0), 0);
        }
        return (Kinds.DONE, Reasons.NONE, id);
    }

    /// @dev Where a copy's protection rule is kept, beside the copy.
    function _ruleSlot(bytes32 k) private pure returns (bytes32) {
        return keccak256(abi.encode(k, "rule"));
    }

    /// @dev The leader's position as it is now (a mint and burn before this call reads empty, never a false copy):
    ///      still the leader's, in the follow's pool, and the price still near the range the leader chose. `most` is
    ///      the most liquidity the copy may take: the leader's own times the follow's share (100 % when unset). Anyone
    ///      can mint a position to any wallet, so a stranger's dust in a followed wallet makes a dust copy, never one
    ///      as large as the follower's caps.
    function _leaderRange(Follow storage f, Ctx memory c, PoolKey memory key, uint256 leaderTokenId)
        private
        view
        returns (uint8, int24 lower, int24 upper, uint128 most)
    {
        IPositionManager posm = c.posm;
        uint128 lead = posm.getPositionLiquidity(leaderTokenId);
        if (lead == 0) return (Reasons.LEADER_CLOSED, 0, 0, 0);
        try INft(address(posm)).ownerOf(leaderTokenId) returns (address holder) {
            if (holder != f.v.leader) return (Reasons.LEADER_CLOSED, 0, 0, 0);
        } catch {
            return (Reasons.LEADER_CLOSED, 0, 0, 0);
        }
        (PoolKey memory lk, PositionInfo info) = posm.getPoolAndPositionInfo(leaderTokenId);
        if (PoolId.unwrap(lk.toId()) != f.v.pool) return (Reasons.NOT_YOUR_POOL, 0, 0, 0);
        lower = info.tickLower();
        upper = info.tickUpper();
        (, int24 tick,,) = c.pm.getSlot0(key.toId());
        // the leader opened it around the price it saw: past its range by more than `maxDrift`, the price was moved
        if (tick < lower - f.v.maxDrift || tick > upper + f.v.maxDrift) return (Reasons.DRIFT, 0, 0, 0);
        uint256 share = f.v.shareBps == 0 ? 10_000 : f.v.shareBps;
        most = uint128(uint256(lead) * share / 10_000);
        if (most == 0) return (Reasons.NOTHING_TO_COPY, 0, 0, 0);
        return (0, lower, upper, most);
    }

    /// @dev Mints the copy for the follower: the most liquidity their caps, balances and allowances allow, pulling
    ///      exactly what it needs and sending back what the mint left.
    function _mintCopy(Follow storage f, Ctx memory c, PoolKey memory key, int24 lower, int24 upper, uint128 most)
        private
        returns (uint8, uint256 id, int24 tick)
    {
        uint160 sqrtP;
        (sqrtP, tick,,) = c.pm.getSlot0(key.toId());
        address user = f.owner;
        uint128 liquidity = PositionLib.liquidityFor(
            c, key, lower, upper, _usable(c, user, key.currency0, f.v.cap0), _usable(c, user, key.currency1, f.v.cap1)
        );
        if (liquidity > most) liquidity = most;
        if (liquidity == 0) return (_shortReason(c, user, key, f.v.cap0, f.v.cap1), 0, tick);
        (uint256 n0, uint256 n1) = _need(sqrtP, lower, upper, liquidity);
        // worth less than the follower's minimum (currency1 valued at the pool's price): not worth its gas or its rule
        uint256 min = f.v.minValue0;
        if (min != 0 && n0 + _in0(n1, sqrtP) < min) return (Reasons.TOO_SMALL, 0, tick);
        _pull(c, user, key.currency0, n0);
        _pull(c, user, key.currency1, n1);
        uint256 used0;
        uint256 used1;
        (id, used0, used1) = PositionLib.add(c, key, 0, lower, upper, n0, n1, user);
        _send(user, key.currency0, n0 - used0);
        _send(user, key.currency1, n1 - used1);
        return (0, id, tick);
    }

    /// @dev `amount1` of currency1 in currency0 at `sqrtP` (amount1 · 2^192 / sqrtP²), rounded once: where currency0 is
    ///      the dearer token sqrtP is small, and a second rounding would be multiplied by 2^96 / sqrtP.
    function _in0(uint256 amount1, uint160 sqrtP) private pure returns (uint256) {
        if (sqrtP <= type(uint128).max) return FullMath.mulDiv(amount1, 1 << 192, uint256(sqrtP) * sqrtP);
        return FullMath.mulDiv(FullMath.mulDiv(amount1, 1 << 96, sqrtP), 1 << 96, sqrtP);
    }

    /// @notice The leader closed: close the follower's copy into their wallet (the follow's payout), if it is still
    ///         theirs and still ours to act on.
    function close(
        Follow storage f,
        mapping(bytes32 => uint256) storage copyOf,
        Ctx memory c,
        PoolKey memory key,
        uint256 followId,
        uint256 leaderTokenId,
        address executor
    ) external returns (uint8, uint8, uint256) {
        IPositionManager posm = c.posm;
        bytes32 k = keccak256(abi.encode(followId, leaderTokenId));
        uint256 id = copyOf[k];
        if (id == 0) return (Kinds.SKIPPED, Reasons.NOTHING_TO_COPY, 0);
        delete copyOf[k];
        // Keep in range re-ranges a copy into a new position and its rules move with it: its rule knows where it is
        uint256 ruleId = copyOf[_ruleSlot(k)];
        if (ruleId != 0) {
            delete copyOf[_ruleSlot(k)];
            (,,, RuleView memory r) = IRulesFor(executor).getRule(ruleId);
            if (r.tokenId != 0) id = r.tokenId;
        }
        address user = f.owner;
        try INft(address(posm)).ownerOf(id) returns (address holder) {
            if (holder != user) return (Kinds.SKIPPED, Reasons.COPY_CLOSED, id);
        } catch {
            return (Kinds.SKIPPED, Reasons.COPY_CLOSED, id);
        }
        if (!INft(address(posm)).isApprovedForAll(user, address(this)) && INft(address(posm)).getApproved(id) != address(this)) {
            return (Kinds.SKIPPED, Reasons.NOT_ALLOWED, id);
        }
        (uint256 g0, uint256 g1) = PositionLib.takeOut(c, key, id, true, f.v.slippageBps);
        bool skipped;
        uint8 payout = f.v.payout & 0x7f;
        if (payout != Kinds.PAY_BOTH) {
            // one token: the other side is swapped, as a caught self-call (if it can't fill, both tokens come home)
            bool zeroForOne = payout == Kinds.PAY_TOKEN1;
            uint256 amt = zeroForOne ? g0 : g1;
            if (amt != 0) {
                try ISwapStepCopy(address(this)).swapStep(key, zeroForOne, amt, f.v.slippageBps, 0) returns (uint256 spent, uint256 out) {
                    (g0, g1) = zeroForOne ? (g0 - spent, g1 + out) : (g0 + out, g1 - spent);
                } catch {
                    skipped = true;
                }
            }
        }
        _send(user, key.currency0, g0);
        _send(user, key.currency1, g1);
        return (Kinds.DONE, skipped ? Reasons.SWAP_SKIPPED : Reasons.NONE, id);
    }

    // ---------------------------------------------------------------- copying a swap

    /// @notice Sells the follower's share of the leader's trade in the follow's pool, no worse than the leader's
    ///         own price less slippage, and arms the follow's protection on what it bought.
    function trade(
        Follow storage f,
        Ctx memory c,
        PoolKey memory key,
        address tokenIn,
        uint256 amountIn,
        address tokenOut,
        uint256 amountOut,
        address executor
    ) external returns (uint8, uint8, uint256, uint256) {
        FollowView storage v = f.v;
        address t0 = Currency.unwrap(key.currency0);
        address t1 = Currency.unwrap(key.currency1);
        if (!((tokenIn == t0 && tokenOut == t1) || (tokenIn == t1 && tokenOut == t0))) {
            return (Kinds.SKIPPED, Reasons.NOT_YOUR_POOL, 0, 0);
        }
        if (amountIn == 0 || amountOut == 0) return (Kinds.SKIPPED, Reasons.NOTHING_TO_COPY, 0, 0);
        bool zeroForOne = tokenIn == t0;
        if ((zeroForOne && v.side == Copy.SELLS_1) || (!zeroForOne && v.side == Copy.SELLS_0)) {
            return (Kinds.SKIPPED, Reasons.DIRECTION, 0, 0);
        }
        // the leader's fill as a price (currency1 per currency0), against this pool's price now
        (, int24 tick,,) = c.pm.getSlot0(key.toId());
        int24 filled = zeroForOne ? _tickOf(amountIn, amountOut) : _tickOf(amountOut, amountIn);
        if (_dist(tick, filled) > v.maxDrift) return (Kinds.SKIPPED, Reasons.OFF_MARKET, 0, 0);

        address user = f.owner;
        uint256 size = _swapSize(c, f, zeroForOne, amountIn, key);
        if (size == 0) {
            uint8 why = _allowance(c, user, Currency.wrap(tokenIn)) == 0 ? Reasons.ALLOWANCE_SHORT : Reasons.NOTHING_TO_COPY;
            return (Kinds.SKIPPED, why, 0, 0);
        }
        // no worse than the leader's own price, less the follow's slippage
        uint256 minOut = FullMath.mulDiv(FullMath.mulDiv(size, amountOut, amountIn), 10_000 - v.slippageBps, 10_000);
        Currency cin = Currency.wrap(tokenIn);
        Currency cout = Currency.wrap(tokenOut);
        _pull(c, user, cin, size);
        uint256 spent;
        uint256 got;
        try ISwapStepCopy(address(this)).swapStep(key, zeroForOne, size, v.slippageBps, minOut) returns (uint256 sp, uint256 o) {
            (spent, got) = (sp, o);
        } catch (bytes memory err) {
            if (bytes4(err) != NoFill.selector) {
                assembly ("memory-safe") {
                    revert(add(err, 0x20), mload(err))
                }
            }
            _send(user, cin, size); // nothing filled within the bounds: the wallet is as it was
            return (Kinds.SKIPPED, Reasons.ORDER_NO_FILL, 0, 0);
        }
        _send(user, cin, size - spent);
        _send(user, cout, got);
        if (zeroForOne) f.spent0 += uint128(spent);
        else f.spent1 += uint128(spent);
        if (v.protect == Copy.PROTECT_EXIT) _protect(executor, user, v, key, 0, tick, tokenOut, got);
        return (Kinds.DONE, Reasons.NONE, spent, got);
    }

    /// @dev The follower's share of the leader's trade, within the per-copy cap, today's cap, the balance and the
    ///      Permit2 allowance. The day's spend resets at UTC midnight.
    function _swapSize(Ctx memory c, Follow storage f, bool zeroForOne, uint256 amountIn, PoolKey memory key)
        private
        returns (uint256 size)
    {
        FollowView storage v = f.v;
        if (f.day != uint32(block.timestamp / 1 days)) {
            f.spent0 = 0;
            f.spent1 = 0;
        }
        size = FullMath.mulDiv(amountIn, v.shareBps, 10_000);
        uint256 cap = zeroForOne ? v.cap0 : v.cap1;
        uint256 dayCap = zeroForOne ? v.dayCap0 : v.dayCap1;
        uint256 spentToday = zeroForOne ? f.spent0 : f.spent1;
        if (dayCap != 0) cap = _min(cap, dayCap > spentToday ? dayCap - spentToday : 0);
        size = _min(size, _usable(c, f.owner, zeroForOne ? key.currency0 : key.currency1, cap));
    }

    // ---------------------------------------------------------------- protection

    /// @dev The follow's protection as the follower's own Executor rule: on a copied position, Keep in range or
    ///      an exit on whichever side comes first; on a copied buy, a sale of what was bought, either side (an OCO).
    function _protect(
        address executor,
        address user,
        FollowView storage v,
        PoolKey memory key,
        uint256 tokenId,
        int24 tick,
        address bought,
        uint256 amount
    ) internal returns (uint256) {
        RuleInput[] memory r = new RuleInput[](1);
        RuleInput memory x = r[0];
        x.slippageBps = v.slippageBps;
        x.maxDrift = v.maxDrift;
        x.expiresAt = v.expiresAt;
        x.tokenId = tokenId;
        if (v.protect == Copy.PROTECT_KEEP) {
            x.trigger = Kinds.OUT_OF_RANGE;
            x.action = Kinds.RERANGE;
            x.options = Kinds.OPT_SWAP;
        } else {
            int24 lo = v.belowTicks == 0 ? int24(0) : _clampTick(int256(tick) - v.belowTicks);
            int24 hi = v.aboveTicks == 0 ? int24(0) : _clampTick(int256(tick) + v.aboveTicks);
            x.trigger = v.belowTicks == 0 ? Kinds.ABOVE : v.aboveTicks == 0 ? Kinds.BELOW : Kinds.EITHER;
            x.below = lo;
            x.above = hi;
            if (bought == address(0)) {
                x.action = Kinds.EXIT;
                x.payout = v.payout;
            } else {
                x.action = Kinds.SWAP;
                x.orderPool = key;
                x.tokenIn = bought;
                x.amount = uint128(amount);
                x.limit = uint128(amount); // what this copy bought, once: never more of the wallet's balance
            }
        }
        return IRulesFor(executor).createFor(user, r)[0];
    }

    // ---------------------------------------------------------------- helpers

    /// @dev What a follower lets us take of a token now: the cap, their balance and the live Permit2 allowance.
    function _usable(Ctx memory c, address user, Currency currency, uint256 cap) private view returns (uint256) {
        if (cap == 0) return 0;
        return _min(_min(cap, currency.balanceOf(user)), _allowance(c, user, currency));
    }

    function _allowance(Ctx memory c, address user, Currency currency) private view returns (uint256) {
        (uint160 allowed, uint48 expiration,) = c.permit2.allowance(user, Currency.unwrap(currency), address(this));
        return expiration < block.timestamp ? 0 : allowed;
    }

    function _shortReason(Ctx memory c, address user, PoolKey memory key, uint128 cap0, uint128 cap1)
        private
        view
        returns (uint8)
    {
        bool expired0 = cap0 != 0 && _allowance(c, user, key.currency0) == 0;
        bool expired1 = cap1 != 0 && _allowance(c, user, key.currency1) == 0;
        return expired0 || expired1 ? Reasons.ALLOWANCE_SHORT : Reasons.NOTHING_TO_COPY;
    }

    function _pull(Ctx memory c, address user, Currency currency, uint256 amount) private {
        if (amount != 0) c.permit2.transferFrom(user, address(this), uint160(amount), Currency.unwrap(currency));
    }

    function _send(address user, Currency currency, uint256 amount) private {
        if (amount != 0) currency.transfer(user, amount);
    }

    /// @dev The amounts a liquidity needs at the live price, rounded up (what the mint will ask for).
    function _need(uint160 sqrtP, int24 lower, int24 upper, uint128 liquidity)
        private
        pure
        returns (uint256 a0, uint256 a1)
    {
        uint160 sqrtA = TickMath.getSqrtPriceAtTick(lower);
        uint160 sqrtB = TickMath.getSqrtPriceAtTick(upper);
        if (sqrtP <= sqrtA) {
            a0 = SqrtPriceMath.getAmount0Delta(sqrtA, sqrtB, liquidity, true);
        } else if (sqrtP < sqrtB) {
            a0 = SqrtPriceMath.getAmount0Delta(sqrtP, sqrtB, liquidity, true);
            a1 = SqrtPriceMath.getAmount1Delta(sqrtA, sqrtP, liquidity, true);
        } else {
            a1 = SqrtPriceMath.getAmount1Delta(sqrtA, sqrtB, liquidity, true);
        }
    }

    /// @dev The tick of a fill: `amount1` of currency1 for `amount0` of currency0. A ratio beyond what a tick can
    ///      say reads as the far end, which no live price is within `maxDrift` of.
    function _tickOf(uint256 amount0, uint256 amount1) private pure returns (int24) {
        if (amount0 == 0 || amount1 >> 64 >= amount0) return TickMath.MAX_TICK;
        uint256 sqrtP = _sqrt(FullMath.mulDiv(amount1, 1 << 192, amount0));
        if (sqrtP < TickMath.MIN_SQRT_PRICE) return TickMath.MIN_TICK;
        if (sqrtP >= TickMath.MAX_SQRT_PRICE) return TickMath.MAX_TICK;
        return TickMath.getTickAtSqrtPrice(uint160(sqrtP));
    }

    function _sqrt(uint256 x) private pure returns (uint256 r) {
        if (x == 0) return 0;
        uint256 xx = x;
        r = 1;
        if (xx >= 1 << 128) {
            xx >>= 128;
            r <<= 64;
        }
        if (xx >= 1 << 64) {
            xx >>= 64;
            r <<= 32;
        }
        if (xx >= 1 << 32) {
            xx >>= 32;
            r <<= 16;
        }
        if (xx >= 1 << 16) {
            xx >>= 16;
            r <<= 8;
        }
        if (xx >= 1 << 8) {
            xx >>= 8;
            r <<= 4;
        }
        if (xx >= 1 << 4) {
            xx >>= 4;
            r <<= 2;
        }
        if (xx >= 1 << 2) r <<= 1;
        for (uint256 i; i < 7; ++i) {
            r = (r + x / r) >> 1;
        }
        uint256 r1 = x / r;
        return r < r1 ? r : r1;
    }

    function _clampTick(int256 t) private pure returns (int24) {
        if (t > Kinds.MAX_TICK) return Kinds.MAX_TICK;
        if (t < -Kinds.MAX_TICK) return -Kinds.MAX_TICK;
        return int24(t);
    }

    function _dist(int24 a, int24 b) private pure returns (int24) {
        return a > b ? a - b : b - a;
    }

    function _min(uint256 a, uint256 b) private pure returns (uint256) {
        return a < b ? a : b;
    }
}
