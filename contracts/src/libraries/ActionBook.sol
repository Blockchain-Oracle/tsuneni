// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PositionInfo} from "@uniswap/v4-periphery/src/libraries/PositionInfoLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PositionLib} from "./PositionLib.sol";
import {RuleBook} from "./RuleBook.sol";
import {
    Kinds,
    Reasons,
    Rule,
    RuleView,
    ExecState,
    Ctx,
    OpenInput,
    Returned,
    Swapped,
    Kept,
    NotPositionOwner,
    Drift,
    NoFill
} from "../Types.sol";

interface ISwapStep {
    function swapStep(PoolKey calldata key, bool zeroForOne, uint256 amountIn, uint16 slippageBps)
        external
        returns (uint256 spent, uint256 out);
}

interface IWETH {
    function withdraw(uint256 amount) external;
}

interface IERC20Balance {
    function balanceOf(address owner) external view returns (uint256);
}

interface INftOwner {
    function ownerOf(uint256 id) external view returns (address);
}

/// @title The Executor's actions (external library: runs in the Executor's storage by delegatecall)
/// @notice Each action measures what it hands back by the Executor's balance change since the action began, so
///         whatever it took out, swapped or had left over goes to the wallet and nothing else the Executor holds
///         is ever touched. Swaps carry a price limit from the live tick and the rule's slippage; the callback's
///         drift check has already bounded the live tick against the price the Watcher saw.
library ActionBook {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using CurrencyLibrary for Currency;

    // ---------------------------------------------------------------- the rule actions

    /// @notice Runs a rule's action (the Executor has checked everything else). Returns an ack status and reason;
    ///         a revert anywhere rolls the whole action back and is acknowledged as failed.
    function act(ExecState storage s, Ctx memory c, uint256 ruleId, int24 tick)
        external
        returns (uint8 status, uint8 reason)
    {
        Rule storage r = s.rules[ruleId];
        uint8 a = r.v.action;
        PoolKey memory key = s.poolKeys[r.v.actionPool];
        if (a == Kinds.RERANGE) return _reRange(s, c, ruleId, key, tick);
        if (a == Kinds.EXIT) return _exit(s, c, ruleId, key);
        if (a == Kinds.SWAP) return _order(s, c, ruleId, key);
        return _fees(s, c, ruleId, key);
    }

    /// @notice Keep in range: burn and re-mint the same width just beyond the price (no swap), or around it
    ///         with a rebalancing swap; then carry every rule on the old position to the new one.
    function _reRange(ExecState storage s, Ctx memory c, uint256 ruleId, PoolKey memory key, int24 tick)
        private
        returns (uint8, uint8)
    {
        Rule storage r = s.rules[ruleId];
        RuleView storage v = r.v;
        int24 lower = v.lower;
        int24 upper = v.upper;
        bool centred = v.options & Kinds.OPT_SWAP != 0;
        (int24 nl, int24 nu, bool ok) = centred
            ? PositionLib.centeredRange(tick, upper - lower, key.tickSpacing)
            : PositionLib.swapFreeRange(tick, upper - lower, key.tickSpacing, tick < lower);
        if (!ok) return (Kinds.SKIPPED, Reasons.RANGE_INVALID);
        if (nl == lower && nu == upper) return (Kinds.SKIPPED, Reasons.ALREADY_PLACED);
        _ran(r);
        address user = r.owner;
        uint256 old = v.tokenId;
        (uint256 s0, uint256 s1) = _bal(key);
        // fees to the wallet: collect them first; they stay out of the new position and are paid out at the end
        if (v.options & Kinds.OPT_FEES_TO_WALLET != 0) PositionLib.takeOut(c, key, old, false, 0);
        (uint256 m0, uint256 m1) = _bal(key);
        (uint256 g0, uint256 g1) = PositionLib.takeOut(c, key, old, true, v.slippageBps);
        if (centred) _rebalance(c, key, ruleId, nl, nu, g0, g1, v.slippageBps);
        (uint256 b0, uint256 b1) = _bal(key);
        (uint256 id,,) = PositionLib.add(c, key, 0, nl, nu, b0 - m0, b1 - m1, user);
        _settleOut(s, c, ruleId, user, key, s0, s1, v.payout);
        RuleBook.carry(s, c, old, id, nl, nu, bytes32(0));
        return (Kinds.DONE, Reasons.NONE);
    }

    /// @notice Exit: the burn must succeed; the optional swap to one token is tried on its own, and if it fails
    ///         the wallet gets both tokens and the exit still counts as done. A ladder rung (`shareBps` below 100%)
    ///         takes that share of the position's liquidity as it is now, so a compound or re-range between rungs
    ///         is fine; the position and its other rules stay, and the rung's next step starts.
    function _exit(ExecState storage s, Ctx memory c, uint256 ruleId, PoolKey memory key)
        private
        returns (uint8, uint8)
    {
        Rule storage r = s.rules[ruleId];
        RuleView storage v = r.v;
        uint256 share = v.shareBps;
        bool rung = share != 0 && share < 10_000;
        (uint256 s0, uint256 s1) = _bal(key);
        (uint256 g0, uint256 g1) = rung
            ? PositionLib.takePart(
                c, key, v.tokenId, uint128(uint256(c.posm.getPositionLiquidity(v.tokenId)) * share / 10_000), v.slippageBps
            )
            : PositionLib.takeOut(c, key, v.tokenId, true, v.slippageBps);
        bool skipped = _toOne(key, ruleId, g0, g1, v.payout, v.slippageBps);
        _settleOut(s, c, ruleId, r.owner, key, s0, s1, v.payout);
        RuleBook.complete(s, c, ruleId, !rung);
        return (Kinds.DONE, skipped ? Reasons.SWAP_SKIPPED : Reasons.NONE);
    }

    /// @notice Collect (fees to the wallet, optionally as one token) or compound (fees back into the position,
    ///         with an optional rebalancing swap; whatever can't be added goes to the wallet).
    function _fees(ExecState storage s, Ctx memory c, uint256 ruleId, PoolKey memory key)
        private
        returns (uint8, uint8 reason)
    {
        Rule storage r = s.rules[ruleId];
        RuleView storage v = r.v;
        {
            (uint160 sqrtP,,,) = c.pm.getSlot0(key.toId());
            (uint256 f0, uint256 f1) = PositionLib.pendingFees(c, key, v.tokenId, v.lower, v.upper);
            uint256 worth = f1 + PositionLib.in1(f0, sqrtP);
            if (worth == 0 || worth < v.minFees) {
                v.lastAt = uint48(block.timestamp); // checked: wait a full interval before looking again
                return (Kinds.SKIPPED, Reasons.UNDER_THRESHOLD);
            }
        }
        _ran(r);
        address user = r.owner;
        (uint256 s0, uint256 s1) = _bal(key);
        (uint256 g0, uint256 g1) = PositionLib.takeOut(c, key, v.tokenId, false, 0);
        if (v.action == Kinds.COLLECT) {
            if (_toOne(key, ruleId, g0, g1, v.payout, v.slippageBps)) reason = Reasons.SWAP_SKIPPED;
        } else {
            if (v.options & Kinds.OPT_SWAP != 0) {
                _tryRebalance(c, key, ruleId, v.lower, v.upper, g0, g1, v.slippageBps);
            }
            (uint256 b0, uint256 b1) = _bal(key);
            if (PositionLib.liquidityFor(c, key, v.lower, v.upper, b0 - s0, b1 - s1) == 0) {
                reason = Reasons.SWAP_SKIPPED; // nothing could be added at this price: the fees go to the wallet
            } else {
                PositionLib.add(c, key, v.tokenId, v.lower, v.upper, b0 - s0, b1 - s1, user);
            }
        }
        _settleOut(s, c, ruleId, user, key, s0, s1, v.payout);
        RuleBook.activateNext(s, c, ruleId);
        return (Kinds.DONE, reason);
    }

    /// @notice A token order: pull "all of it" (the smallest of the fill size, what's left of the rule's own
    ///         limit, the wallet balance and the Permit2 allowance), swap it, send the proceeds and any unsold rest
    ///         back. A price-triggered order completes after it fills; a recurring one when its limit is reached.
    ///         If nothing fills within the slippage (no liquidity in that band), nothing moves and the order stays
    ///         armed: the Watcher backs off and calls again while the trigger holds.
    function _order(ExecState storage s, Ctx memory c, uint256 ruleId, PoolKey memory key)
        private
        returns (uint8, uint8)
    {
        Rule storage r = s.rules[ruleId];
        RuleView storage v = r.v;
        address user = r.owner;
        address tokenIn = v.tokenIn;
        uint256 amt = v.limit - v.spent;
        if (v.amount != 0 && v.amount < amt) amt = v.amount;
        uint256 have = IERC20Balance(tokenIn).balanceOf(user);
        (uint160 allowed, uint48 expiration,) = c.permit2.allowance(user, tokenIn, address(this));
        if (expiration < block.timestamp) allowed = 0;
        if (allowed < have) have = allowed;
        if (have < amt) amt = have;
        if (amt == 0) return (Kinds.SKIPPED, Reasons.ORDER_FUNDS_SHORT);
        (uint256 s0, uint256 s1) = _bal(key);
        bool zeroForOne = tokenIn == Currency.unwrap(key.currency0);
        (uint256 spent, uint256 out) = _sell(s, c, user, key, zeroForOne, amt, v.slippageBps);
        if (spent == 0) return _noFill(v);
        _ran(r);
        emit Swapped(ruleId, zeroForOne, spent, out);
        v.spent += uint128(spent);
        _settleOut(s, c, ruleId, user, key, s0, s1, v.payout);
        if (v.trigger != Kinds.SCHEDULE || v.spent >= v.limit) RuleBook.complete(s, c, ruleId, false);
        else RuleBook.activateNext(s, c, ruleId);
        return (Kinds.DONE, Reasons.NONE);
    }

    // ---------------------------------------------------------------- owner-run actions

    /// @notice Mints a new position for `user` from tokens pulled through Permit2 (and native ETH sent with the
    ///         call), optionally rebalancing a single-token deposit with a swap first. Leftovers go back.
    function open(ExecState storage s, Ctx memory c, OpenInput calldata o, address user, uint256 nativeIn)
        external
        returns (uint256 tokenId)
    {
        PoolKey memory key = o.key;
        _checkDrift(c, key, o.expectedTick, o.maxDrift);
        (uint256 s0, uint256 s1) = _bal(key);
        if (key.currency0.isAddressZero()) {
            s0 -= nativeIn; // the ETH sent for the position counts as the user's, not the Executor's
        } else if (o.amount0 != 0) {
            c.permit2.transferFrom(user, address(this), o.amount0, Currency.unwrap(key.currency0));
        }
        if (o.amount1 != 0) c.permit2.transferFrom(user, address(this), o.amount1, Currency.unwrap(key.currency1));
        if (o.swap) _rebalance(c, key, 0, o.lower, o.upper, o.amount0, o.amount1, o.slippageBps);
        (uint256 b0, uint256 b1) = _bal(key);
        (tokenId,,) = PositionLib.add(c, key, 0, o.lower, o.upper, b0 - s0, b1 - s1, user);
        _settleOut(s, c, 0, user, key, s0, s1, Kinds.PAY_BOTH);
    }

    /// @notice Moves a position to a new range (optionally rebalancing with a swap, which is how "re-centre"
    ///         works) and carries its rules to the new position.
    function moveRange(
        ExecState storage s,
        Ctx memory c,
        uint256 tokenId,
        int24 lower,
        int24 upper,
        bool swap,
        uint16 slippageBps,
        int24 expectedTick,
        int24 maxDrift
    ) external returns (uint256 newTokenId) {
        PoolKey memory key = _ownedKey(c, tokenId);
        _checkDrift(c, key, expectedTick, maxDrift);
        (uint256 s0, uint256 s1) = _bal(key);
        (uint256 g0, uint256 g1) = PositionLib.takeOut(c, key, tokenId, true, slippageBps);
        if (swap) _rebalance(c, key, 0, lower, upper, g0, g1, slippageBps);
        (uint256 b0, uint256 b1) = _bal(key);
        (newTokenId,,) = PositionLib.add(c, key, 0, lower, upper, b0 - s0, b1 - s1, msg.sender);
        _settleOut(s, c, 0, msg.sender, key, s0, s1, Kinds.PAY_BOTH);
        RuleBook.carry(s, c, tokenId, newTokenId, lower, upper, bytes32(0));
    }

    /// @notice Closes a position into the wallet, as both tokens or one, and stops its rules.
    function close(
        ExecState storage s,
        Ctx memory c,
        uint256 tokenId,
        uint8 payout,
        uint16 slippageBps,
        int24 expectedTick,
        int24 maxDrift
    ) external {
        PoolKey memory key = _ownedKey(c, tokenId);
        _checkDrift(c, key, expectedTick, maxDrift);
        (uint256 s0, uint256 s1) = _bal(key);
        (uint256 g0, uint256 g1) = PositionLib.takeOut(c, key, tokenId, true, slippageBps);
        _toOne(key, 0, g0, g1, payout, slippageBps);
        _settleOut(s, c, 0, msg.sender, key, s0, s1, payout);
        RuleBook.stopPosition(s, c, tokenId, Reasons.CLOSED_BY_YOU, false, 0);
    }

    // ---------------------------------------------------------------- swaps

    /// @notice A swap through the Executor's own unlock (the Executor's `swapStep` calls this, so a failed swap
    ///         can be caught without undoing what came before it). A swap that fills nothing reverts `NoFill`:
    ///         through an empty band v4 still moves the price to the limit, and a caught no-fill leaves it as it was.
    function swapNow(Ctx memory c, PoolKey memory key, bool zeroForOne, uint256 amountIn, uint16 slippageBps)
        external
        returns (uint256 spent, uint256 out)
    {
        (spent, out) = _swap(c, key, zeroForOne, amountIn, slippageBps);
        if (spent == 0) revert NoFill();
    }

    /// @notice Sells `amt` of the wallet's token (a token order or a rebalance): pulled through Permit2, swapped as
    ///         a caught self-call. If nothing fills within the slippage, the swap is undone and the tokens go
    ///         straight back, so `spent` is 0 and the wallet is as it was. Any other swap failure reverts the action.
    function _sell(
        ExecState storage s,
        Ctx memory c,
        address user,
        PoolKey memory key,
        bool zeroForOne,
        uint256 amt,
        uint16 slippageBps
    ) internal returns (uint256 spent, uint256 out) {
        Currency tokenIn = zeroForOne ? key.currency0 : key.currency1;
        uint256 before = tokenIn.balanceOfSelf();
        c.permit2.transferFrom(user, address(this), uint160(amt), Currency.unwrap(tokenIn));
        try ISwapStep(address(this)).swapStep(key, zeroForOne, amt, slippageBps) returns (uint256 sp, uint256 o) {
            return (sp, o);
        } catch (bytes memory err) {
            if (bytes4(err) != NoFill.selector) {
                assembly ("memory-safe") {
                    revert(add(err, 0x20), mload(err))
                }
            }
            // what arrived goes back, as it came (WETH stays WETH): never more, so nothing else held here is touched
            _send(s, c, user, tokenIn, tokenIn.balanceOfSelf() - before, false);
        }
    }

    /// @notice A sale that filled nothing: the rule stays armed and nothing counts as run. A scheduled one (or a
    ///         rebalance) waits a full interval, as after any run; a price-triggered one is called again, backed
    ///         off by the Watcher, while its trigger holds.
    function _noFill(RuleView storage v) internal returns (uint8, uint8) {
        if (Kinds.needsInterval(v.trigger, v.action)) v.lastAt = uint48(block.timestamp);
        return (Kinds.SKIPPED, Reasons.ORDER_NO_FILL);
    }

    /// @notice The PoolManager's unlock callback: swap exact-in up to the price limit, then pay what's owed and
    ///         take what's due (to the Executor), whichever way each currency's delta points.
    function onUnlock(IPoolManager pm, bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, bool zeroForOne, uint256 amountIn, uint160 limit) =
            abi.decode(data, (PoolKey, bool, uint256, uint160));
        BalanceDelta d = pm.swap(
            key, SwapParams({zeroForOne: zeroForOne, amountSpecified: -int256(amountIn), sqrtPriceLimitX96: limit}), ""
        );
        int128 a0 = d.amount0();
        int128 a1 = d.amount1();
        _resolve(pm, key.currency0, a0);
        _resolve(pm, key.currency1, a1);
        (int128 i, int128 o) = zeroForOne ? (a0, a1) : (a1, a0);
        return abi.encode(i < 0 ? uint256(uint128(-i)) : 0, o > 0 ? uint256(uint128(o)) : 0);
    }

    function _swap(Ctx memory c, PoolKey memory key, bool zeroForOne, uint256 amountIn, uint16 slippageBps)
        internal
        returns (uint256 spent, uint256 out)
    {
        if (amountIn == 0) return (0, 0);
        (, int24 tick,,) = c.pm.getSlot0(key.toId());
        // one basis point of price is about one tick: the limit stops the swap that far past the live price
        int24 limitTick = zeroForOne ? tick - int24(uint24(slippageBps)) : tick + int24(uint24(slippageBps)) + 1;
        if (limitTick <= TickMath.MIN_TICK) limitTick = TickMath.MIN_TICK + 1;
        if (limitTick >= TickMath.MAX_TICK) limitTick = TickMath.MAX_TICK - 1;
        bytes memory res = c.pm.unlock(abi.encode(key, zeroForOne, amountIn, TickMath.getSqrtPriceAtTick(limitTick)));
        (spent, out) = abi.decode(res, (uint256, uint256));
    }

    function _resolve(IPoolManager pm, Currency currency, int128 amount) private {
        if (amount < 0) {
            uint256 owe = uint256(uint128(-amount));
            pm.sync(currency);
            if (currency.isAddressZero()) {
                pm.settle{value: owe}();
            } else {
                currency.transfer(address(pm), owe);
                pm.settle();
            }
        } else if (amount > 0) {
            pm.take(currency, address(this), uint256(uint128(amount)));
        }
    }

    /// @notice Swaps the side in excess so the amounts fit a range at the live price (reverts if the swap does).
    function _rebalance(
        Ctx memory c,
        PoolKey memory key,
        uint256 ruleId,
        int24 lower,
        int24 upper,
        uint256 x0,
        uint256 x1,
        uint16 slippageBps
    ) internal {
        (uint160 sqrtP,,,) = c.pm.getSlot0(key.toId());
        (bool zeroForOne, uint256 amt) = PositionLib.rebalance(
            sqrtP, TickMath.getSqrtPriceAtTick(lower), TickMath.getSqrtPriceAtTick(upper), x0, x1
        );
        (uint256 spent, uint256 out) = _swap(c, key, zeroForOne, amt, slippageBps);
        if (spent != 0) emit Swapped(ruleId, zeroForOne, spent, out);
    }

    /// @notice The same, caught: compounding without the swap is the fallback.
    function _tryRebalance(
        Ctx memory c,
        PoolKey memory key,
        uint256 ruleId,
        int24 lower,
        int24 upper,
        uint256 x0,
        uint256 x1,
        uint16 slippageBps
    ) internal {
        (uint160 sqrtP,,,) = c.pm.getSlot0(key.toId());
        (bool zeroForOne, uint256 amt) = PositionLib.rebalance(
            sqrtP, TickMath.getSqrtPriceAtTick(lower), TickMath.getSqrtPriceAtTick(upper), x0, x1
        );
        if (amt == 0) return;
        try ISwapStep(address(this)).swapStep(key, zeroForOne, amt, slippageBps) returns (uint256 spent, uint256 out) {
            emit Swapped(ruleId, zeroForOne, spent, out);
        } catch {}
    }

    /// @notice Swaps everything into the payout's one token, if it names one. Returns true if that swap failed or
    ///         filled nothing (undone, so the wallet gets both tokens and the price stays where it was).
    function _toOne(
        PoolKey memory key,
        uint256 ruleId,
        uint256 g0,
        uint256 g1,
        uint8 payout,
        uint16 slippageBps
    ) internal returns (bool failed) {
        uint8 want = payout & 0x7f;
        bool zeroForOne;
        uint256 amt;
        if (want == Kinds.PAY_TOKEN0 && g1 != 0) {
            amt = g1;
        } else if (want == Kinds.PAY_TOKEN1 && g0 != 0) {
            (zeroForOne, amt) = (true, g0);
        } else {
            return false;
        }
        try ISwapStep(address(this)).swapStep(key, zeroForOne, amt, slippageBps) returns (uint256 spent, uint256 out) {
            emit Swapped(ruleId, zeroForOne, spent, out);
        } catch {
            failed = true;
        }
    }

    // ---------------------------------------------------------------- paying out

    /// @notice Sends the wallet everything the action left with the Executor (its balance above the start), as
    ///         ETH or WETH per the payout's high bit. A transfer the wallet refuses is kept for it to claim.
    function _settleOut(
        ExecState storage s,
        Ctx memory c,
        uint256 ruleId,
        address user,
        PoolKey memory key,
        uint256 s0,
        uint256 s1,
        uint8 payout
    ) internal {
        (uint256 b0, uint256 b1) = _bal(key);
        uint256 o0 = b0 - s0;
        uint256 o1 = b1 - s1;
        bool unwrap = payout & Kinds.PAY_UNWRAP != 0;
        _send(s, c, user, key.currency0, o0, unwrap);
        _send(s, c, user, key.currency1, o1, unwrap);
        emit Returned(ruleId, user, o0, o1);
    }

    function _send(ExecState storage s, Ctx memory c, address user, Currency currency, uint256 amount, bool unwrap)
        internal
    {
        if (amount == 0) return;
        address token = Currency.unwrap(currency);
        if (token == address(0) || (unwrap && token == c.weth)) {
            if (token != address(0)) IWETH(token).withdraw(amount);
            (bool ok,) = user.call{value: amount}("");
            if (!ok) {
                s.claimable[user][address(0)] += amount;
                s.totalClaimableEth += amount;
                emit Kept(user, address(0), amount);
            }
        } else {
            (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(0xa9059cbb, user, amount));
            if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) {
                s.claimable[user][token] += amount;
                emit Kept(user, token, amount);
            }
        }
    }

    // ---------------------------------------------------------------- helpers

    function _ran(Rule storage r) internal {
        uint32 today = uint32(block.timestamp / 1 days); // UTC days, timestamps never block counts
        if (r.day != today) {
            r.day = today;
            r.doneToday = 0;
        }
        ++r.doneToday;
        r.v.lastAt = uint48(block.timestamp);
    }

    function _bal(PoolKey memory key) internal view returns (uint256, uint256) {
        return (key.currency0.balanceOfSelf(), key.currency1.balanceOfSelf());
    }

    function _ownedKey(Ctx memory c, uint256 tokenId) internal view returns (PoolKey memory key) {
        if (INftOwner(address(c.posm)).ownerOf(tokenId) != msg.sender) revert NotPositionOwner();
        (key,) = c.posm.getPoolAndPositionInfo(tokenId);
    }

    function _checkDrift(Ctx memory c, PoolKey memory key, int24 expectedTick, int24 maxDrift) internal view {
        (, int24 tick,,) = c.pm.getSlot0(key.toId());
        int24 d = tick > expectedTick ? tick - expectedTick : expectedTick - tick;
        if (d > maxDrift) revert Drift();
    }
}
