// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {PositionInfo, PositionInfoLibrary} from "@uniswap/v4-periphery/src/libraries/PositionInfoLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {PositionLib} from "./PositionLib.sol";
import {ActionBook} from "./ActionBook.sol";
import {RuleBook} from "./RuleBook.sol";
import {
    Kinds,
    Reasons,
    Rule,
    RuleView,
    RuleInput,
    ExecState,
    FeeCheck,
    Ctx,
    OpenInput,
    MoveInput,
    Move,
    BridgeRoute,
    Swapped,
    BridgeSent,
    Arrived,
    MoveRegistered,
    NotPositionOwner,
    BadRule,
    Drift
} from "../Types.sol";

interface ISpokePool {
    function depositV3Now(
        address depositor,
        address recipient,
        address inputToken,
        address outputToken,
        uint256 inputAmount,
        uint256 outputAmount,
        uint256 destinationChainId,
        address exclusiveRelayer,
        uint32 fillDeadlineOffset,
        uint32 exclusivityParameter,
        bytes calldata message
    ) external payable;

    function numberOfDeposits() external view returns (uint32);
}

/// @dev Uniswap v3 NonfungiblePositionManager (refs/uniswap-v3-periphery).
interface IV3Npm {
    struct DecreaseLiquidityParams {
        uint256 tokenId;
        uint128 liquidity;
        uint256 amount0Min;
        uint256 amount1Min;
        uint256 deadline;
    }

    struct CollectParams {
        uint256 tokenId;
        address recipient;
        uint128 amount0Max;
        uint128 amount1Max;
    }

    function positions(uint256 tokenId)
        external
        view
        returns (
            uint96 nonce,
            address operator,
            address token0,
            address token1,
            uint24 fee,
            int24 tickLower,
            int24 tickUpper,
            uint128 liquidity,
            uint256 feeGrowthInside0LastX128,
            uint256 feeGrowthInside1LastX128,
            uint128 tokensOwed0,
            uint128 tokensOwed1
        );

    function ownerOf(uint256 tokenId) external view returns (address);
    function decreaseLiquidity(DecreaseLiquidityParams calldata params) external payable returns (uint256, uint256);
    function collect(CollectParams calldata params) external payable returns (uint256, uint256);
    function burn(uint256 tokenId) external payable;
}

interface IERC20M {
    function balanceOf(address) external view returns (uint256);
}

interface IWETHM {
    function withdraw(uint256) external;
}

interface IArrivalSelf {
    function openArrival(bytes32 moveId, address owner, address token, uint256 amount, int24 seen)
        external
        returns (uint256 tokenId);
}

/// @title Moves and rebalances (external library: runs in the Executor's storage by delegatecall)
/// @notice Moving a position to another pool on this chain or, through Across, to a pool on the other chain (and
///         opening it there on arrival); moving a Uniswap v3 position to v4; keeping a wallet's two tokens at a
///         target share. Like every action, each one hands back exactly what it left with the Executor.
library MoveBook {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for *;
    using PositionInfoLibrary for PositionInfo;
    using CurrencyLibrary for Currency;

    uint256 internal constant Q96 = 0x1000000000000000000000000;
    /// @dev Inside Across's 6-hour fill-deadline buffer (SpokePool.fillDeadlineBuffer on both testnets).
    uint32 internal constant FILL_DEADLINE_OFFSET = 3 hours;

    function act(ExecState storage s, Ctx memory c, uint256 ruleId, int24 tick, int24 aux)
        external
        returns (uint8, uint8)
    {
        // a fees Move (same chain only) moves once the target out-earns this pool; a check that doesn't is quiet
        if (s.rules[ruleId].v.trigger == Kinds.FEES && !_earnsMore(s, c, ruleId)) {
            s.rules[ruleId].v.lastAt = uint48(block.timestamp); // the next look is an interval away (the Watcher mirrors it)
            return (Kinds.SKIPPED, Reasons.FEES_NOT_HIGHER);
        }
        RuleView storage v = s.rules[ruleId].v;
        PoolKey memory key = s.poolKeys[v.actionPool];
        if (v.action == Kinds.REBALANCE) return _rebalanceWallet(s, c, ruleId, key);
        if (v.destChainId == block.chainid) return _moveHere(s, c, ruleId, key, aux);
        tick;
        return _moveOut(s, c, ruleId, key, aux);
    }

    // ---------------------------------------------------------------- Move on this chain

    /// @notice Burn, swap to the target pool's ratio, mint the same width around the target's price, and carry
    ///         every rule to the new position (its pool too). `seen` is the target pool's tick the Watcher saw.
    function _moveHere(ExecState storage s, Ctx memory c, uint256 ruleId, PoolKey memory key, int24 seen)
        private
        returns (uint8, uint8)
    {
        Rule storage r = s.rules[ruleId];
        RuleView storage v = r.v;
        PoolKey memory tk = s.poolKeys[v.targetPool];
        (, int24 tt,,) = c.pm.getSlot0(tk.toId());
        if (_dist(tt, seen) > v.maxDrift) return (Kinds.SKIPPED, Reasons.DRIFT); // the target's price was moved
        (int24 nl, int24 nu, bool ok) = PositionLib.centeredRange(tt, _width(v.upper - v.lower, tk.tickSpacing), tk.tickSpacing);
        if (!ok) return (Kinds.SKIPPED, Reasons.RANGE_INVALID);
        address user = r.owner;
        uint256 old = v.tokenId;
        (uint256 s0, uint256 s1) = ActionBook._bal(key);
        (uint256 g0, uint256 g1) = PositionLib.takeOut(c, key, old, true, v.slippageBps);
        ActionBook._rebalance(c, tk, ruleId, nl, nu, g0, g1, v.slippageBps);
        (uint256 b0, uint256 b1) = ActionBook._bal(key);
        (uint256 id,,) = PositionLib.add(c, tk, 0, nl, nu, b0 - s0, b1 - s1, user);
        ActionBook._settleOut(s, c, ruleId, user, key, s0, s1, v.payout);
        bytes32 target = v.targetPool;
        RuleBook.complete(s, c, ruleId, false); // the move is done; the others follow the position
        RuleBook.carry(s, c, old, id, nl, nu, target);
        return (Kinds.DONE, Reasons.NONE);
    }

    // ---------------------------------------------------------------- Move to the other chain (Across)

    /// @notice Checks the route's limits before anything is burned; then burns, swaps everything into the bridge
    ///         token, and deposits it on Across with the owner as depositor (refunds go to them) and the Executor
    ///         on the destination chain as recipient. The message names the move, the owner and the destination
    ///         pool's tick the Watcher saw (`seen`), which bounds the price the position opens at.
    function _moveOut(ExecState storage s, Ctx memory c, uint256 ruleId, PoolKey memory key, int24 seen)
        private
        returns (uint8, uint8)
    {
        Rule storage r = s.rules[ruleId];
        RuleView storage v = r.v;
        address token = v.tokenIn;
        BridgeRoute memory rt = s.routes[v.destChainId][token];
        address peer = s.peers[v.destChainId];
        bool in0 = token == Currency.unwrap(key.currency0);
        {
            uint256 worth = _worthIn(c, key, v, in0);
            if (rt.outToken == address(0) || peer == address(0) || worth < rt.min || worth > rt.max) {
                return (Kinds.SKIPPED, Reasons.BRIDGE_LIMIT);
            }
        }
        address user = r.owner;
        (uint256 s0, uint256 s1) = ActionBook._bal(key);
        (uint256 g0, uint256 g1) = PositionLib.takeOut(c, key, v.tokenId, true, v.slippageBps);
        // everything into the bridge token (this swap must succeed, or nothing moves: one atomic action)
        ActionBook._swap(c, key, !in0, in0 ? g1 : g0, v.slippageBps);
        uint256 amount = (in0 ? key.currency0.balanceOfSelf() - s0 : key.currency1.balanceOfSelf() - s1);
        if (amount > rt.max) amount = rt.max; // the rest goes back to the wallet below
        if (amount < rt.min) revert BadRule(33);
        _deposit(c, ruleId, v, user, peer, rt.outToken, amount, seen);
        ActionBook._settleOut(s, c, ruleId, user, key, s0, s1, v.payout);
        RuleBook.complete(s, c, ruleId, true);
        return (Kinds.DONE, Reasons.NONE);
    }

    /// @dev The Across deposit itself: the owner is the depositor (an unfilled deposit is refunded to them, never
    ///      to us), the peer Executor the recipient, and the message names the move, the owner and `seen`.
    function _deposit(
        Ctx memory c,
        uint256 ruleId,
        RuleView storage v,
        address user,
        address peer,
        address outToken,
        uint256 amount,
        int24 seen
    ) private {
        address token = v.tokenIn;
        uint256 out = amount * (10_000 - v.maxFeeBps) / 10_000;
        PositionLib.safeApprove(token, c.spokePool, amount);
        uint256 depositId = ISpokePool(c.spokePool).numberOfDeposits();
        ISpokePool(c.spokePool).depositV3Now(
            user, peer, token, outToken, amount, out, v.destChainId, address(0), FILL_DEADLINE_OFFSET, 0,
            abi.encode(v.moveId, user, seen)
        );
        emit BridgeSent(
            ruleId, v.moveId, depositId, token, amount, out, v.destChainId, uint32(block.timestamp) + FILL_DEADLINE_OFFSET
        );
    }

    /// @dev The position's worth (principal and uncollected fees) in the bridge token at the live price.
    function _worthIn(Ctx memory c, PoolKey memory key, RuleView storage v, bool in0) private view returns (uint256) {
        (uint160 sqrtP,,,) = c.pm.getSlot0(key.toId());
        (uint256 a0, uint256 a1) = PositionLib.amountsFor(
            sqrtP,
            TickMath.getSqrtPriceAtTick(v.lower),
            TickMath.getSqrtPriceAtTick(v.upper),
            c.posm.getPositionLiquidity(v.tokenId)
        );
        (uint256 f0, uint256 f1) = PositionLib.pendingFees(c, key, v.tokenId, v.lower, v.upper);
        a0 += f0;
        a1 += f1;
        return in0 ? a0 + _in0(a1, sqrtP) : a1 + PositionLib.in1(a0, sqrtP);
    }

    // ---------------------------------------------------------------- arrival on this chain

    /// @notice Registers a cross-chain Move's destination here, with the rules its new position gets (they wait,
    ///         inactive, until it arrives).
    function register(ExecState storage s, Ctx memory c, bytes32 moveId, MoveInput calldata m, RuleInput[] calldata rules)
        external
        returns (uint256[] memory ids)
    {
        if (moveId == bytes32(0) || s.moves[moveId].owner != address(0)) revert BadRule(34);
        bytes32 pool = PoolId.unwrap(m.pool.toId());
        (uint160 sp,,,) = c.pm.getSlot0(PoolId.wrap(pool));
        address t0 = Currency.unwrap(m.pool.currency0);
        if (
            sp == 0 || m.width <= 0 || m.maxDrift <= 0 || m.token == address(0)
                || (m.token != t0 && m.token != Currency.unwrap(m.pool.currency1))
                || (m.expiresAt != 0 && m.expiresAt <= block.timestamp)
        ) revert BadRule(35);
        if (s.poolKeys[pool].tickSpacing == 0) s.poolKeys[pool] = m.pool;
        Move storage mv = s.moves[moveId];
        mv.owner = msg.sender;
        mv.state = 1;
        mv.options = m.options;
        mv.width = m.width;
        mv.maxDrift = m.maxDrift;
        mv.expiresAt = m.expiresAt;
        mv.token = m.token;
        mv.minAmount = m.minAmount;
        mv.pool = pool;
        mv.epoch = s.epoch[msg.sender];
        if (rules.length != 0) ids = RuleBook.create(s, c, rules, 0, pool, msg.sender);
        mv.rules = ids;
        emit MoveRegistered(moveId, msg.sender, pool, m.minAmount, ids);
    }

    /// @notice Across delivered `amount` of `token` (already in the Executor) with a message. Never reverts: the
    ///         move opens once (the registered owner, token, minimum and expiry must all match) or the tokens go to
    ///         the owner the message names; with no readable owner, they're kept for the Executor's owner to return.
    function arrive(ExecState storage s, Ctx memory c, address token, uint256 amount, bytes memory message) external {
        if (message.length != 96) {
            s.claimable[s.owner][token] += amount; // unreadable: kept, never lost
            emit Arrived(bytes32(0), address(0), token, amount, 0, false, Reasons.UNKNOWN_MOVE);
            return;
        }
        bytes32 moveId;
        address owner;
        int24 seen;
        assembly ("memory-safe") {
            moveId := mload(add(message, 0x20))
            owner := and(mload(add(message, 0x40)), 0xffffffffffffffffffffffffffffffffffffffff)
            seen := signextend(2, mload(add(message, 0x60)))
        }
        Move storage mv = s.moves[moveId];
        uint8 reason;
        if (mv.state == 0 || mv.owner != owner) reason = Reasons.UNKNOWN_MOVE;
        else if (mv.state == 2) reason = Reasons.ALREADY_OPENED;
        else if (mv.epoch != s.epoch[owner]) reason = Reasons.LEFT;
        else if (token != mv.token) reason = Reasons.WRONG_TOKEN;
        else if (amount < mv.minAmount) reason = Reasons.SHORT_AMOUNT;
        else if (mv.expiresAt != 0 && block.timestamp > mv.expiresAt) reason = Reasons.EXPIRED;
        if (reason == 0) {
            mv.state = 2; // single use, before anything external
            try IArrivalSelf(address(this)).openArrival(moveId, owner, token, amount, seen) returns (uint256 tokenId) {
                emit Arrived(moveId, owner, token, amount, tokenId, true, 0);
                return;
            } catch {
                reason = Reasons.OPEN_FAILED;
            }
        }
        if (owner == address(0)) {
            s.claimable[s.owner][token] += amount;
        } else {
            ActionBook._send(s, c, owner, Currency.wrap(token), amount, false); // kept as claimable if refused
        }
        emit Arrived(moveId, owner, token, amount, 0, false, reason);
    }

    /// @notice Opens the arrived move's position (the Executor's self-call, so a failure here leaves the tokens to
    ///         be sent to the owner instead). Beside the price with no swap by default; around it with a swap if
    ///         the move asked. The price must be within the move's bound of the tick the Watcher saw at fire time.
    function openArrival(ExecState storage s, Ctx memory c, bytes32 moveId, address owner, address token, uint256 amount, int24 seen)
        external
        returns (uint256 tokenId)
    {
        Move storage mv = s.moves[moveId];
        PoolKey memory key = s.poolKeys[mv.pool];
        (, int24 tick,,) = c.pm.getSlot0(key.toId());
        if (_dist(tick, seen) > mv.maxDrift) revert Drift();
        bool in0 = token == Currency.unwrap(key.currency0);
        (uint256 s0, uint256 s1) = ActionBook._bal(key);
        if (in0) s0 -= amount; // the arrived tokens are the owner's, not the Executor's
        else s1 -= amount;
        int24 width = _width(mv.width, key.tickSpacing);
        int24 nl;
        int24 nu;
        bool ok;
        if (mv.options & Kinds.OPT_SWAP != 0) {
            (nl, nu, ok) = PositionLib.centeredRange(tick, width, key.tickSpacing);
            if (!ok) revert BadRule(36);
            ActionBook._rebalance(c, key, 0, nl, nu, in0 ? amount : 0, in0 ? 0 : amount, 300);
        } else {
            // swap-free: a currency0-only range sits just above the price, a currency1-only one just below
            (nl, nu, ok) = PositionLib.swapFreeRange(tick, width, key.tickSpacing, in0);
            if (!ok) revert BadRule(36);
        }
        (uint256 b0, uint256 b1) = ActionBook._bal(key);
        (tokenId,,) = PositionLib.add(c, key, 0, nl, nu, b0 - s0, b1 - s1, owner);
        ActionBook._settleOut(s, c, 0, owner, key, s0, s1, Kinds.PAY_BOTH);
        RuleBook.bindArrival(s, c, mv.rules, tokenId, nl, nu);
    }

    // ---------------------------------------------------------------- v3 → v4 (owner-run)

    /// @notice Takes a Uniswap v3 position's liquidity and fees (the v3 NFT approved to the Executor), burns the
    ///         empty v3 NFT, and mints the v4 position for the owner in one transaction; leftovers go back.
    function fromV3(ExecState storage s, Ctx memory c, uint256 v3Id, uint256 min0, uint256 min1, OpenInput calldata o)
        external
        returns (uint256 tokenId)
    {
        IV3Npm npm = IV3Npm(c.v3Npm);
        if (npm.ownerOf(v3Id) != msg.sender) revert NotPositionOwner();
        PoolKey memory key = o.key;
        (,, address t0, address t1,,,, uint128 liq,,,,) = npm.positions(v3Id);
        bool native = key.currency0.isAddressZero();
        // v3 holds WETH where a v4 pool may use native ETH (always v4's currency0, while v3 sorts WETH by address)
        address a = native ? c.weth : Currency.unwrap(key.currency0);
        address b = Currency.unwrap(key.currency1);
        if (!((t0 == a && t1 == b) || (t0 == b && t1 == a))) revert BadRule(37);
        ActionBook._checkDrift(c, key, o.expectedTick, o.maxDrift);
        (uint256 s0, uint256 s1) = ActionBook._bal(key);
        uint256 w0 = native ? IERC20M(c.weth).balanceOf(address(this)) : 0;
        if (liq != 0) {
            npm.decreaseLiquidity(IV3Npm.DecreaseLiquidityParams(v3Id, liq, min0, min1, block.timestamp));
        }
        npm.collect(IV3Npm.CollectParams(v3Id, address(this), type(uint128).max, type(uint128).max));
        npm.burn(v3Id); // empty now: principal and fees are all here
        if (native) IWETHM(c.weth).withdraw(IERC20M(c.weth).balanceOf(address(this)) - w0);
        (uint256 g0, uint256 g1) = ActionBook._bal(key);
        if (o.swap) ActionBook._rebalance(c, key, 0, o.lower, o.upper, g0 - s0, g1 - s1, o.slippageBps);
        (g0, g1) = ActionBook._bal(key);
        (tokenId,,) = PositionLib.add(c, key, 0, o.lower, o.upper, g0 - s0, g1 - s1, msg.sender);
        ActionBook._settleOut(s, c, 0, msg.sender, key, s0, s1, Kinds.PAY_BOTH);
    }

    // ---------------------------------------------------------------- Rebalance (wallet tokens)

    /// @notice Reads the wallet's two tokens at the pool price; inside the drift band it skips (re-armed for its
    ///         interval); outside, it sells the excess side through Permit2, within that token's own cap.
    function _rebalanceWallet(ExecState storage s, Ctx memory c, uint256 ruleId, PoolKey memory key)
        private
        returns (uint8, uint8)
    {
        Rule storage r = s.rules[ruleId];
        RuleView storage v = r.v;
        address user = r.owner;
        address t0 = Currency.unwrap(key.currency0);
        address t1 = Currency.unwrap(key.currency1);
        (uint160 sqrtP,,,) = c.pm.getSlot0(key.toId());
        uint256 b0 = IERC20M(t0).balanceOf(user);
        uint256 b1 = IERC20M(t1).balanceOf(user);
        uint256 total = PositionLib.in1(b0, sqrtP) + b1;
        if (total == 0) return (Kinds.SKIPPED, Reasons.ORDER_FUNDS_SHORT);
        uint256 share = PositionLib.in1(b0, sqrtP) * 10_000 / total;
        uint256 target = v.targetBps;
        if ((share > target ? share - target : target - share) <= v.driftBps) {
            v.lastAt = uint48(block.timestamp); // checked: wait a full interval before looking again
            return (Kinds.SKIPPED, Reasons.UNDER_THRESHOLD);
        }
        bool zeroForOne = share > target; // too much currency0: sell it
        if (zeroForOne ? v.spent >= v.amount : v.spent1 >= v.limit) {
            // it may sell no more of this token: paused (it says so) rather than paid for every interval to skip;
            // raising the cap and resuming starts it again
            v.status = Kinds.PAUSED;
            ++v.version;
            RuleBook.emitRule(s, c, ruleId);
            return (Kinds.SKIPPED, Reasons.CAP_SPENT);
        }
        uint256 amt;
        if (zeroForOne) {
            amt = _in0((share - target) * total / 10_000, sqrtP);
            amt = _min(amt, v.amount - v.spent);
        } else {
            amt = _min((target - share) * total / 10_000, v.limit - v.spent1);
        }
        address tokenIn = zeroForOne ? t0 : t1;
        (uint160 allowed, uint48 expiration,) = c.permit2.allowance(user, tokenIn, address(this));
        if (expiration < block.timestamp) allowed = 0;
        amt = _min(_min(amt, allowed), zeroForOne ? b0 : b1);
        if (amt == 0) return (Kinds.SKIPPED, Reasons.ORDER_FUNDS_SHORT);
        (uint256 s0, uint256 s1) = ActionBook._bal(key);
        (uint256 spent, uint256 out) = ActionBook._sell(s, c, user, key, zeroForOne, amt, v.slippageBps);
        if (spent == 0) return ActionBook._noFill(v); // no liquidity within the slippage: the wallet is as it was
        ActionBook._ran(r);
        emit Swapped(ruleId, zeroForOne, spent, out);
        if (zeroForOne) v.spent += uint128(spent);
        else v.spent1 += uint128(spent);
        ActionBook._settleOut(s, c, ruleId, user, key, s0, s1, v.payout);
        // both caps used up: it can never trade again, so it completes with what it sold instead of waking (and
        // being paid for) every interval to skip
        if (v.spent >= v.amount && v.spent1 >= v.limit) RuleBook.complete(s, c, ruleId, false);
        else RuleBook.activateNext(s, c, ruleId);
        return (Kinds.DONE, Reasons.NONE);
    }

    // ---------------------------------------------------------------- fees Move

    /// @notice A fees Move's check. What one unit of liquidity earned in each pool since the last check, from the
    ///         pools' own fee growth (exact, the LPs' share after any protocol fee; no estimate from swap logs),
    ///         valued in currency1 at this pool's price. Liquidity units of one pair mean the same in every fee
    ///         tier, so the two compare directly. True once the target out-earned this pool by `feeEdgeBps` on
    ///         enough checks in a row to cover `wait` (one is enough when there is no wait).
    function _earnsMore(ExecState storage s, Ctx memory c, uint256 ruleId) private returns (bool) {
        RuleView storage v = s.rules[ruleId].v;
        FeeCheck storage f = s.feeChecks[ruleId];
        PoolId here = PoolId.wrap(v.actionPool);
        (uint160 sqrtP,,,) = c.pm.getSlot0(here);
        uint256 earnedHere = _earned(c, here, f, true, sqrtP);
        uint256 earnedThere = _earned(c, PoolId.wrap(v.targetPool), f, false, sqrtP);
        bool more = f.at != 0 && earnedThere != 0
            && FullMath.mulDiv(earnedThere, 10_000, 10_000 + uint256(v.feeEdgeBps)) > earnedHere;
        f.at = uint48(block.timestamp);
        f.streak = more ? f.streak + 1 : 0;
        if (more && uint256(f.streak) * v.interval >= v.wait) {
            delete s.feeChecks[ruleId];
            return true;
        }
        return false;
    }

    /// @dev One pool's fee growth since the last check, valued in currency1; stores the new snapshot.
    function _earned(Ctx memory c, PoolId id, FeeCheck storage f, bool here, uint160 sqrtP)
        private
        returns (uint256 worth)
    {
        (uint256 g0, uint256 g1) = c.pm.getFeeGrowthGlobals(id);
        unchecked {
            // fee growth is allowed to wrap (Pool.sol): the difference is still what was earned
            worth = here ? _worth(g0 - f.here0, g1 - f.here1, sqrtP) : _worth(g0 - f.there0, g1 - f.there1, sqrtP);
        }
        if (here) (f.here0, f.here1) = (g0, g1);
        else (f.there0, f.there1) = (g0, g1);
    }

    /// @dev Fee growth of both tokens valued in currency1. Each part is capped at 2^128 (a pool with almost no
    ///      liquidity can show absurd growth per unit), so the sum never overflows and never reverts the check.
    function _worth(uint256 g0, uint256 g1, uint160 sqrtP) private pure returns (uint256) {
        if (g0 > type(uint128).max) g0 = type(uint128).max;
        if (g1 > type(uint128).max) g1 = type(uint128).max;
        return FullMath.mulDiv(FullMath.mulDiv(g0, sqrtP, Q96), sqrtP, Q96) + g1;
    }

    // ---------------------------------------------------------------- helpers

    /// @dev An amount of currency1 valued in currency0 at a price.
    function _in0(uint256 amount1, uint160 sqrtP) private pure returns (uint256) {
        return FullMath.mulDiv(FullMath.mulDiv(amount1, Q96, sqrtP), Q96, sqrtP);
    }

    /// @dev A width in ticks rounded to a pool's spacing (at least one spacing).
    function _width(int24 width, int24 spacing) private pure returns (int24 w) {
        w = (width + spacing / 2) / spacing * spacing;
        if (w < spacing) w = spacing;
    }

    function _dist(int24 a, int24 b) private pure returns (int24) {
        return a > b ? a - b : b - a;
    }

    function _min(uint256 a, uint256 b) private pure returns (uint256) {
        return a < b ? a : b;
    }
}
