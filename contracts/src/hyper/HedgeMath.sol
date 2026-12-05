// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";

/// @title HedgeMath
/// @notice How much of each token a Uniswap v4 position holds at a price, as Uniswap computes it. A linked library,
///         so the HedgeExecutor fits a HyperEVM small block.
library HedgeMath {
    /// @notice How much of currency0 (or currency1) a position of `liquidity` over [lower, upper) holds at `tick`.
    function tokenHeld(uint128 liquidity, int24 lower, int24 upper, int24 tick, bool token0)
        external
        pure
        returns (uint256)
    {
        uint160 sa = TickMath.getSqrtPriceAtTick(lower);
        uint160 sb = TickMath.getSqrtPriceAtTick(upper);
        if (token0) {
            if (tick >= upper) return 0;
            uint160 sp = tick < lower ? sa : TickMath.getSqrtPriceAtTick(tick);
            return SqrtPriceMath.getAmount0Delta(sp, sb, liquidity, false);
        }
        if (tick < lower) return 0;
        uint160 sq = tick >= upper ? sb : TickMath.getSqrtPriceAtTick(tick);
        return SqrtPriceMath.getAmount1Delta(sa, sq, liquidity, false);
    }
}
