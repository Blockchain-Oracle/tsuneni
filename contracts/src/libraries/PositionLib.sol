// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Actions} from "@uniswap/v4-periphery/src/libraries/Actions.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {PositionInfo, PositionInfoLibrary} from "@uniswap/v4-periphery/src/libraries/PositionInfoLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {FixedPoint128} from "@uniswap/v4-core/src/libraries/FixedPoint128.sol";
import {Ctx, NoLiquidity, TransferFailed} from "../Types.sol";

/// @title Uniswap v4 position mechanics, run inside the Executor (internal library: inlined where used)
/// @notice Every function moves tokens only between the PositionManager, the PoolManager and the Executor, and
///         measures what it received by balance deltas, so it never touches anything else the Executor holds.
library PositionLib {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for *;
    using PositionInfoLibrary for PositionInfo;
    using CurrencyLibrary for Currency;

    uint256 internal constant Q96 = 0x1000000000000000000000000;

    /// @notice Takes a position's tokens out to the Executor: all of it (`burn`) or its fees only. Always to the
    ///         Executor, never straight to a wallet, so a wallet that refuses a payout can't undo the action.
    function takeOut(Ctx memory c, PoolKey memory key, uint256 tokenId, bool burn, uint16 slippageBps)
        internal
        returns (uint256 got0, uint256 got1)
    {
        uint256 b0 = key.currency0.balanceOfSelf();
        uint256 b1 = key.currency1.balanceOfSelf();
        bytes[] memory params = new bytes[](2);
        bytes memory actions;
        if (burn) {
            (uint128 min0, uint128 min1) = minOut(c, key, tokenId, slippageBps);
            actions = abi.encodePacked(uint8(Actions.BURN_POSITION), uint8(Actions.TAKE_PAIR));
            params[0] = abi.encode(tokenId, min0, min1, bytes(""));
        } else {
            actions = abi.encodePacked(uint8(Actions.DECREASE_LIQUIDITY), uint8(Actions.TAKE_PAIR));
            params[0] = abi.encode(tokenId, uint256(0), uint128(0), uint128(0), bytes(""));
        }
        params[1] = abi.encode(key.currency0, key.currency1, address(this));
        c.posm.modifyLiquidities(abi.encode(actions, params), block.timestamp);
        got0 = key.currency0.balanceOfSelf() - b0;
        got1 = key.currency1.balanceOfSelf() - b1;
    }

    /// @notice Takes `liquidity` out of a position to the Executor (a ladder rung): at least its worth at the live
    ///         price less slippage (the minimums bind the principal; the decrease also collects every fee waiting).
    function takePart(Ctx memory c, PoolKey memory key, uint256 tokenId, uint128 liquidity, uint16 slippageBps)
        internal
        returns (uint256 got0, uint256 got1)
    {
        (, PositionInfo info) = c.posm.getPoolAndPositionInfo(tokenId);
        (uint160 sqrtP,,,) = c.pm.getSlot0(key.toId());
        (uint256 a0, uint256 a1) = amountsFor(
            sqrtP, TickMath.getSqrtPriceAtTick(info.tickLower()), TickMath.getSqrtPriceAtTick(info.tickUpper()), liquidity
        );
        uint256 b0 = key.currency0.balanceOfSelf();
        uint256 b1 = key.currency1.balanceOfSelf();
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(
            tokenId,
            uint256(liquidity),
            uint128(a0 * (10_000 - slippageBps) / 10_000),
            uint128(a1 * (10_000 - slippageBps) / 10_000),
            bytes("")
        );
        params[1] = abi.encode(key.currency0, key.currency1, address(this));
        c.posm.modifyLiquidities(
            abi.encode(abi.encodePacked(uint8(Actions.DECREASE_LIQUIDITY), uint8(Actions.TAKE_PAIR)), params),
            block.timestamp
        );
        got0 = key.currency0.balanceOfSelf() - b0;
        got1 = key.currency1.balanceOfSelf() - b1;
    }

    /// @notice Adds the Executor's tokens as liquidity: mints a new position for `owner` (tokenId 0) or adds to one.
    ///         Each currency is closed whichever way its delta points (an add can also credit fees), and native ETH
    ///         goes as value with the rest swept back.
    function add(
        Ctx memory c,
        PoolKey memory key,
        uint256 tokenId,
        int24 lower,
        int24 upper,
        uint256 amt0,
        uint256 amt1,
        address owner
    ) internal returns (uint256 id, uint256 used0, uint256 used1) {
        uint128 liquidity = liquidityFor(c, key, lower, upper, amt0, amt1);
        if (liquidity == 0) revert NoLiquidity();
        bool native = key.currency0.isAddressZero();
        if (!native) approveForPosm(c, key.currency0);
        approveForPosm(c, key.currency1);
        uint256 b0 = key.currency0.balanceOfSelf();
        uint256 b1 = key.currency1.balanceOfSelf();
        bytes[] memory params = new bytes[](native ? 4 : 3);
        bytes memory actions;
        if (tokenId == 0) {
            id = c.posm.nextTokenId();
            actions = abi.encodePacked(uint8(Actions.MINT_POSITION));
            params[0] =
                abi.encode(key, lower, upper, uint256(liquidity), uint128(amt0), uint128(amt1), owner, bytes(""));
        } else {
            id = tokenId;
            actions = abi.encodePacked(uint8(Actions.INCREASE_LIQUIDITY));
            params[0] = abi.encode(tokenId, uint256(liquidity), uint128(amt0), uint128(amt1), bytes(""));
        }
        actions = abi.encodePacked(actions, uint8(Actions.CLOSE_CURRENCY), uint8(Actions.CLOSE_CURRENCY));
        params[1] = abi.encode(key.currency0);
        params[2] = abi.encode(key.currency1);
        if (native) {
            actions = abi.encodePacked(actions, uint8(Actions.SWEEP));
            params[3] = abi.encode(key.currency0, address(this));
        }
        c.posm.modifyLiquidities{value: native ? amt0 : 0}(abi.encode(actions, params), block.timestamp);
        uint256 a0 = key.currency0.balanceOfSelf();
        uint256 a1 = key.currency1.balanceOfSelf();
        used0 = b0 > a0 ? b0 - a0 : 0; // an add that also credited fees can leave more than it started with
        used1 = b1 > a1 ? b1 - a1 : 0;
    }

    /// @notice Liquidity the amounts buy at the live price, with a 0.1% haircut so rounding never asks for more.
    function liquidityFor(Ctx memory c, PoolKey memory key, int24 lower, int24 upper, uint256 amt0, uint256 amt1)
        internal
        view
        returns (uint128)
    {
        (uint160 sqrtP,,,) = c.pm.getSlot0(key.toId());
        return LiquidityAmounts.getLiquidityForAmounts(
            sqrtP,
            TickMath.getSqrtPriceAtTick(lower),
            TickMath.getSqrtPriceAtTick(upper),
            amt0 * 999 / 1000,
            amt1 * 999 / 1000
        );
    }

    /// @notice The least a burn may return: the position's worth at the live price, less the rule's slippage.
    function minOut(Ctx memory c, PoolKey memory key, uint256 tokenId, uint16 slippageBps)
        internal
        view
        returns (uint128 min0, uint128 min1)
    {
        (, PositionInfo info) = c.posm.getPoolAndPositionInfo(tokenId);
        (uint160 sqrtP,,,) = c.pm.getSlot0(key.toId());
        (uint256 a0, uint256 a1) = amountsFor(
            sqrtP,
            TickMath.getSqrtPriceAtTick(info.tickLower()),
            TickMath.getSqrtPriceAtTick(info.tickUpper()),
            c.posm.getPositionLiquidity(tokenId)
        );
        min0 = uint128(a0 * (10_000 - slippageBps) / 10_000);
        min1 = uint128(a1 * (10_000 - slippageBps) / 10_000);
    }

    /// @notice Token amounts a liquidity is worth at a price (rounded down).
    function amountsFor(uint160 sqrtP, uint160 sqrtA, uint160 sqrtB, uint128 liquidity)
        internal
        pure
        returns (uint256 a0, uint256 a1)
    {
        if (sqrtP <= sqrtA) {
            a0 = SqrtPriceMath.getAmount0Delta(sqrtA, sqrtB, liquidity, false);
        } else if (sqrtP < sqrtB) {
            a0 = SqrtPriceMath.getAmount0Delta(sqrtP, sqrtB, liquidity, false);
            a1 = SqrtPriceMath.getAmount1Delta(sqrtA, sqrtP, liquidity, false);
        } else {
            a1 = SqrtPriceMath.getAmount1Delta(sqrtA, sqrtB, liquidity, false);
        }
    }

    /// @notice Fees a position has earned and not collected, read from the PoolManager's fee growth.
    function pendingFees(Ctx memory c, PoolKey memory key, uint256 tokenId, int24 lower, int24 upper)
        internal
        view
        returns (uint256 fee0, uint256 fee1)
    {
        PoolId id = key.toId();
        (uint128 liquidity, uint256 last0, uint256 last1) =
            c.pm.getPositionInfo(id, address(c.posm), lower, upper, bytes32(tokenId));
        (uint256 now0, uint256 now1) = c.pm.getFeeGrowthInside(id, lower, upper);
        unchecked {
            fee0 = FullMath.mulDiv(now0 - last0, liquidity, FixedPoint128.Q128);
            fee1 = FullMath.mulDiv(now1 - last1, liquidity, FixedPoint128.Q128);
        }
    }

    /// @notice An amount of currency0 valued in currency1 at a price.
    function in1(uint256 amount0, uint160 sqrtP) internal pure returns (uint256) {
        return FullMath.mulDiv(FullMath.mulDiv(amount0, sqrtP, Q96), sqrtP, Q96);
    }

    /// @notice How much to swap so `x0`, `x1` fit the range [sqrtA, sqrtB] at price sqrtP. Fees and price impact
    ///         are left out, so a little comes back as dust. Solves (x0 - d)·a1 = (x1 + p·d)·a0 for the side in excess,
    ///         where a0:a1 is the range's token ratio at this price.
    function rebalance(uint160 sqrtP, uint160 sqrtA, uint160 sqrtB, uint256 x0, uint256 x1)
        internal
        pure
        returns (bool zeroForOne, uint256 amountIn)
    {
        if (sqrtP <= sqrtA) return (false, x1); // the range is above the price: it takes currency0 only
        if (sqrtP >= sqrtB) return (true, x0); // below the price: currency1 only
        uint256 a0 = SqrtPriceMath.getAmount0Delta(sqrtP, sqrtB, 1e18, false);
        uint256 a1 = SqrtPriceMath.getAmount1Delta(sqrtA, sqrtP, 1e18, false);
        uint256 v0 = in1(a0, sqrtP);
        uint256 den = v0 + a1;
        uint256 l = FullMath.mulDiv(x0, a1, den);
        uint256 r = FullMath.mulDiv(x1, a0, den);
        if (l > r) return (true, l - r);
        l = FullMath.mulDiv(x1, v0, den);
        r = FullMath.mulDiv(in1(x0, sqrtP), a1, den);
        return (false, l > r ? l - r : 0);
    }

    /// @notice A range of the same width just beyond the price, on the side the held token can fund alone: above
    ///         the price when the position fell below its range (it holds currency0), below when it rose above.
    function swapFreeRange(int24 tick, int24 width, int24 spacing, bool belowRange)
        internal
        pure
        returns (int24 lower, int24 upper, bool ok)
    {
        if (width <= 0 || width % spacing != 0) return (0, 0, false);
        int24 f = floorTick(tick, spacing);
        if (belowRange) {
            lower = f + spacing;
            upper = lower + width;
        } else {
            upper = f;
            lower = upper - width;
        }
        ok = inBounds(lower, upper, spacing);
    }

    /// @notice A range of the same width around the price (needs a rebalancing swap).
    function centeredRange(int24 tick, int24 width, int24 spacing)
        internal
        pure
        returns (int24 lower, int24 upper, bool ok)
    {
        if (width <= 0 || width % spacing != 0) return (0, 0, false);
        lower = floorTick(tick, spacing) - width / 2 / spacing * spacing;
        upper = lower + width;
        ok = inBounds(lower, upper, spacing);
    }

    function floorTick(int24 tick, int24 spacing) internal pure returns (int24 f) {
        f = tick / spacing * spacing;
        if (tick < 0 && tick % spacing != 0) f -= spacing;
    }

    function inBounds(int24 lower, int24 upper, int24 spacing) internal pure returns (bool) {
        return lower >= TickMath.minUsableTick(spacing) && upper <= TickMath.maxUsableTick(spacing) && lower < upper;
    }

    /// @notice The PositionManager settles from the Executor through Permit2.
    function approveForPosm(Ctx memory c, Currency currency) internal {
        address token = Currency.unwrap(currency);
        (uint160 amount,,) = c.permit2.allowance(address(this), token, address(c.posm));
        if (amount < type(uint128).max) {
            safeApprove(token, address(c.permit2), type(uint256).max);
            c.permit2.approve(token, address(c.posm), type(uint160).max, type(uint48).max);
        }
    }

    function safeApprove(address token, address spender, uint256 amount) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(0x095ea7b3, spender, amount));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }
}
