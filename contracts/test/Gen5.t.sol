// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import "./EngineBase.sol";
import {BadRule} from "../src/Types.sol";

/// @notice Generation 5's rules through the same fork and harness: laddered exits, a Move to where fees are
///         higher, a trigger a second pool must agree with, and the parked fixes (replace in one step, letting go of
///         a position's notifications, Renew for Rebalance, a Rebalance's two caps).
contract Gen5Test is EngineBase {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    // ================================================================ laddered exits

    function test_ladder_eachRungSellsItsShare_andTheLastClosesThePosition() public {
        RuleInput[] memory xs = new RuleInput[](2);
        xs[0] = _rule(Kinds.BELOW, Kinds.EXIT);
        (xs[0].below, xs[0].shareBps) = (-300, 5_000); // half at -300
        xs[1] = _rule(Kinds.BELOW, Kinds.EXIT);
        xs[1].below = -700; // the rest at -700
        uint256[] memory ids = _createMany(executor, xs);
        _react(FeeMode.Metered);
        uint128 l0 = POSM.getPositionLiquidity(tokenId);
        uint256 b0 = t0.balanceOf(user);

        _move(key, -400);
        CallbackResult[] memory res = _react(FeeMode.Metered);
        assertEq(res.length, 1, "only the first rung");
        assertTrue(res[0].success);
        assertEq(POSM.getPositionLiquidity(tokenId), l0 - l0 / 2, "half the liquidity taken");
        assertEq(I721(address(POSM)).ownerOf(tokenId), user, "the position stays open");
        assertGt(t0.balanceOf(user), b0, "its share paid out");
        assertEq(_view(executor, ids[0]).status, Kinds.COMPLETED, "the rung is used");
        assertEq(_view(executor, ids[1]).status, Kinds.ACTIVE, "the next rung still armed");
        assertEq(_react(FeeMode.Metered).length, 0, "quiet in between");

        _move(key, -800);
        res = _react(FeeMode.Metered);
        assertEq(res.length, 1, "the last rung");
        vm.expectRevert();
        I721(address(POSM)).ownerOf(tokenId); // closed
        assertEq(_view(executor, ids[1]).status, Kinds.COMPLETED);
        _noLeftovers(executor);
    }

    // ================================================================ Move to where fees are higher

    function test_feesMove_movesOnlyOnceTheOtherPoolHasEarnedMoreForItsWait() public {
        PoolKey memory other = PoolKey(key.currency0, key.currency1, 10_000, 200, IHooks(address(0)));
        PM.initialize(other, TickMath.getSqrtPriceAtTick(0));
        _mint(other, bg, -6_000, 6_000, 100_000e18);
        RuleInput memory x = _rule(Kinds.FEES, Kinds.MOVE);
        (x.orderPool, x.interval, x.wait, x.feeEdgeBps) = (other, 60, 120, 1_000); // 10 % more, two checks running
        uint256 id = _create(executor, x);
        _react(FeeMode.Metered);
        assertEq(watcher.scheduledRules().length, 1, "checked on the clock, like a schedule");

        vm.warp(block.timestamp + 61);
        _check(other, 90, id, Kinds.SKIPPED, Reasons.FEES_NOT_HIGHER); // nothing traded: nothing earned there
        // the same swing in both: the 1 % pool earns about 3x per unit of liquidity
        _swing(key);
        _swing(other);
        vm.warp(block.timestamp + 61);
        _check(other, 91, id, Kinds.SKIPPED, Reasons.FEES_NOT_HIGHER); // higher, 60 s of its 120 s
        _swing(key); // only here this time: the run resets
        vm.warp(block.timestamp + 61);
        _check(other, 92, id, Kinds.SKIPPED, Reasons.FEES_NOT_HIGHER);
        _swing(key);
        _swing(other);
        vm.warp(block.timestamp + 61);
        _check(other, 93, id, Kinds.SKIPPED, Reasons.FEES_NOT_HIGHER); // 60 s again
        assertEq(I721(address(POSM)).ownerOf(tokenId), user, "not moved yet");
        _swing(key);
        _swing(other);
        vm.warp(block.timestamp + 61);
        uint256 next = POSM.nextTokenId();
        _check(other, 94, id, Kinds.DONE, Reasons.NONE); // 120 s: moves
        vm.expectRevert();
        I721(address(POSM)).ownerOf(tokenId);
        assertEq(I721(address(POSM)).ownerOf(next), user, "the new position, in the user's wallet");
        (PoolKey memory k,) = POSM.getPoolAndPositionInfo(next);
        assertEq(PoolId.unwrap(k.toId()), PoolId.unwrap(other.toId()), "in the pool that earns more");
        assertEq(_view(executor, id).status, Kinds.COMPLETED);
        _noLeftovers(executor);
    }

    // ================================================================ a second pool must agree

    function test_agreement_actsOnlyWhenTheSecondPoolAgrees() public {
        PoolKey memory check = PoolKey(key.currency0, key.currency1, 500, 10, IHooks(address(0)));
        PM.initialize(check, TickMath.getSqrtPriceAtTick(0));
        _mint(check, bg, -6_000, 6_000, 100_000e18);
        RuleInput memory x = _rule(Kinds.BELOW, Kinds.EXIT);
        (x.below, x.checkKey, x.agreeTicks) = (-300, check, 100);
        uint256 id = _create(executor, x);
        _react(FeeMode.Metered);

        _move(key, -400); // this pool alone (a thin pool pushed, a flash move)
        assertEq(_react(FeeMode.Metered).length, 1, "called back");
        (bool found, Vm.Log memory ack) = _findEmitted(address(executor), Ack.selector);
        assertTrue(found);
        (uint8 status, uint8 reason,) = abi.decode(ack.data, (uint8, uint8, uint256));
        assertEq(status, Kinds.SKIPPED);
        assertEq(reason, Reasons.NO_AGREEMENT, "the other pool still at 0");
        assertEq(_view(executor, id).status, Kinds.ACTIVE, "still armed");
        assertEq(I721(address(POSM)).ownerOf(tokenId), user, "nothing sold");

        _move(check, -380); // the market really moved
        _react(FeeMode.Metered);
        // a disagreement backs the rule off a few blocks (2, doubling each time; never a pause): a pool pushed
        // alone again and again doesn't cost a callback per swap
        vm.roll(block.number + 2);
        _move(key, -410);
        assertEq(_react(FeeMode.Metered).length, 0, "backed off for 4 blocks");
        vm.roll(block.number + 3);
        _move(key, -420); // the next swap after the back-off tries again
        assertEq(_react(FeeMode.Metered).length, 1);
        (found, ack) = _findEmitted(address(executor), Ack.selector);
        (status, reason,) = abi.decode(ack.data, (uint8, uint8, uint256));
        assertEq(status, Kinds.DONE, "both pools agree: exits");
        vm.expectRevert();
        I721(address(POSM)).ownerOf(tokenId);
    }

    // ================================================================ the parked fixes

    function test_replaceRules_swapsAnExitInOneTransaction() public {
        RuleInput memory x = _rule(Kinds.BELOW, Kinds.EXIT);
        x.below = -300;
        uint256 old = _create(executor, x);
        x.below = -500;
        uint256[] memory olds = new uint256[](1);
        olds[0] = old;
        RuleInput[] memory xs = new RuleInput[](1);
        xs[0] = x;
        vm.prank(user);
        uint256[] memory ids = executor.replaceRules(olds, xs);
        assertEq(_view(executor, old).status, Kinds.DELETED, "the old exit is gone");
        RuleView memory v = _view(executor, ids[0]);
        assertEq(v.status, Kinds.ACTIVE, "the new one is live in the same transaction");
        assertEq(v.below, -500);
        assertEq(ISubscriberOf(address(POSM)).subscriber(tokenId), address(executor), "still hears the position");
    }

    function test_deletingTheLastRule_letsGoOfThePositionsNotifications() public {
        uint256 a = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        RuleInput memory x = _rule(Kinds.BELOW, Kinds.EXIT);
        x.below = -300;
        uint256 b = _create(executor, x);
        assertEq(ISubscriberOf(address(POSM)).subscriber(tokenId), address(executor));
        uint256[] memory ids = new uint256[](1);
        ids[0] = a;
        vm.prank(user);
        executor.deleteRules(ids);
        assertEq(ISubscriberOf(address(POSM)).subscriber(tokenId), address(executor), "one rule left: kept");
        ids[0] = b;
        vm.prank(user);
        executor.deleteRules(ids);
        assertEq(ISubscriberOf(address(POSM)).subscriber(tokenId), address(0), "no rule left: let go");
    }

    function test_renewWorksForRebalance_andItCompletesOnlyWhenBothCapsAreSpent() public {
        t0.mint(user, 100e18);
        RuleInput memory x = _rule(Kinds.SCHEDULE, Kinds.REBALANCE);
        (x.tokenId, x.orderPool, x.interval, x.targetBps, x.driftBps) = (0, key, 60, 5_000, 500);
        (x.amount, x.limit) = (10e18, 10e18); // at most 10 of each token, ever
        uint256 id = _create(executor, x);
        vm.prank(user);
        executor.setRuleActive(id, false);
        uint256[] memory ids = new uint256[](1);
        ids[0] = id;
        vm.prank(user);
        executor.renewRules(ids, 0); // a rebalance has no position to re-check
        RuleView memory v = _view(executor, id);
        assertEq(v.status, Kinds.ACTIVE, "renewed");

        vm.warp(block.timestamp + 61);
        _exec(executor, 95, id, v.version, 0, 0, 0, 0);
        v = _view(executor, id);
        assertEq(v.spent, 10e18, "sold token0 up to its cap");
        assertEq(v.status, Kinds.ACTIVE, "still armed: it may yet need to sell token1");

        t1.mint(user, 300e18); // now heavy in token1
        vm.warp(block.timestamp + 61);
        _exec(executor, 96, id, v.version, 0, 0, 0, 0);
        v = _view(executor, id);
        assertEq(v.spent1, 10e18, "sold token1 up to its cap");
        assertEq(v.status, Kinds.COMPLETED, "both caps spent: done");
        _noLeftovers(executor);
    }

    function test_gen5_refusesBadRules() public {
        RuleInput memory x = _rule(Kinds.FEES, Kinds.EXIT);
        _expectBad(x, 39); // a fees check only moves
        x = _rule(Kinds.FEES, Kinds.MOVE);
        (x.orderPool, x.interval, x.destChainId) = (key, 60, UNI);
        _expectBad(x, 39); // and only on this chain
        x = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        x.shareBps = 5_000;
        _expectBad(x, 40); // a share is an exit's
        x = _rule(Kinds.BELOW, Kinds.EXIT);
        (x.below, x.shareBps) = (-300, 10_001);
        _expectBad(x, 40);
        x = _rule(Kinds.BELOW, Kinds.EXIT);
        x.below = -300;
        x.checkKey = PoolKey(key.currency0, Currency.wrap(WETH), 500, 10, IHooks(address(0)));
        x.agreeTicks = 100;
        _expectBad(x, 41); // another pair
        x.checkKey = PoolKey(key.currency0, key.currency1, 500, 10, IHooks(address(0)));
        x.agreeTicks = 0;
        _expectBad(x, 41); // no tolerance
    }

    function test_gas_gen5() public {
        RuleInput memory r = _rule(Kinds.BELOW, Kinds.EXIT);
        (r.below, r.shareBps) = (-300, 2_500);
        uint256 rung = _create(executor, r);
        _move(key, -400);
        console2.log("ladder rung gas (25 %)", _gas(executor, 140, rung, tokenId, -400));

        PoolKey memory check = PoolKey(key.currency0, key.currency1, 500, 10, IHooks(address(0)));
        PM.initialize(check, TickMath.getSqrtPriceAtTick(0));
        _mint(check, bg, -6_000, 6_000, 100_000e18);
        uint256 pos = _mint(key, user, -2_400, 2_400, 1_000e18);
        RuleInput memory a = _rule(Kinds.BELOW, Kinds.EXIT);
        (a.below, a.tokenId, a.checkKey, a.agreeTicks) = (-300, pos, check, 100);
        uint256 agree = _create(executor, a);
        console2.log("agreement skip gas", _gas(executor, 141, agree, pos, -400));

        PoolKey memory other = PoolKey(key.currency0, key.currency1, 10_000, 200, IHooks(address(0)));
        (, int24 t,,) = PM.getSlot0(key.toId());
        PM.initialize(other, TickMath.getSqrtPriceAtTick(t));
        uint256 pos2 = _mint(key, user, -2_400, 2_400, 1_000e18);
        RuleInput memory f = _rule(Kinds.FEES, Kinds.MOVE);
        (f.tokenId, f.orderPool, f.interval, f.wait) = (pos2, other, 60, 60);
        uint256 fees = _create(executor, f);
        vm.warp(block.timestamp + 61);
        console2.log("fees check gas (not higher)", _gas(executor, 142, fees, pos2, t));
    }

    /// @dev What a judge's walk costs the Watcher per reaction: a pool with Keep in range, an exit and a collect.
    function test_gas_watcherReactions_onAJudgesWalk() public {
        RuleInput[] memory xs = new RuleInput[](3);
        xs[0] = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        xs[1] = _rule(Kinds.BELOW, Kinds.EXIT);
        xs[1].below = -2_000;
        xs[2] = _rule(Kinds.SCHEDULE, Kinds.COLLECT);
        xs[2].interval = 3_600;
        _createMany(executor, xs);
        _react(FeeMode.Metered);
        _move(key, 100);
        _react(FeeMode.Metered); // the first swap after the mirror computes the band
        console2.log("watcher: swap inside the band", _swapGas(150));
        console2.log("watcher: swap that crosses the band, one send", _swapGas(-700));
        vm.warp(block.timestamp + 3_601);
        console2.log("watcher: swap after a schedule is due", _swapGas(-650));
    }

    function _swapGas(int24 tick) internal returns (uint256 used) {
        IReactive.LogRecord memory log = IReactive.LogRecord({
            chainId: BASE,
            contractAddress: address(PM),
            topic0: uint256(keccak256("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)")),
            topic1: uint256(PoolId.unwrap(key.toId())),
            topic2: 0,
            topic3: 0,
            data: abi.encode(int128(0), int128(0), TickMath.getSqrtPriceAtTick(tick), uint128(1), tick, uint24(3000)),
            blockNumber: block.number,
            opCode: 3,
            blockHash: 0,
            txHash: 0,
            logIndex: 0
        });
        _switchToChain(LASNA);
        vm.prank(0x8888888888888888888888888888888888888888);
        uint256 g = gasleft();
        watcher.react(log);
        used = g - gasleft();
        _switchToChain(BASE);
        vm.roll(block.number + 10);
    }

    // ================================================================ the Codex review (4 Dec)

    function test_rebalance_capSpentOnTheSideItMustSell_pausesInsteadOfChargingEachInterval() public {
        t0.mint(user, 100e18);
        RuleInput memory x = _rule(Kinds.SCHEDULE, Kinds.REBALANCE);
        (x.tokenId, x.orderPool, x.interval, x.targetBps, x.driftBps, x.amount) = (0, key, 60, 5_000, 500, 30e18);
        uint256 id = _create(executor, x);
        vm.warp(block.timestamp + 61);
        _exec(executor, 80, id, 1, 0, 0, 0, 0); // sells its 30 token0 cap; the wallet is still heavy in token0
        assertEq(_view(executor, id).spent, 30e18);
        vm.warp(block.timestamp + 61);
        vm.expectEmit(true, true, false, true, address(executor));
        emit Ack(81, id, Kinds.SKIPPED, Reasons.CAP_SPENT, 0);
        _exec(executor, 81, id, _view(executor, id).version, 0, 0, 0, 0);
        assertEq(_view(executor, id).status, Kinds.PAUSED, "paused: raise the cap to resume");
    }

    function test_move_agreementWithItsDestination_becomesThePoolItLeft() public {
        PoolKey memory other = PoolKey(key.currency0, key.currency1, 500, 10, IHooks(address(0)));
        PM.initialize(other, TickMath.getSqrtPriceAtTick(0));
        _mint(other, bg, -6_000, 6_000, 100_000e18);
        bytes32 otherId = PoolId.unwrap(other.toId());
        RuleInput memory m = _rule(Kinds.ABOVE, Kinds.MOVE);
        (m.above, m.orderPool) = (200, other);
        _create(executor, m);
        RuleInput memory e = _rule(Kinds.BELOW, Kinds.EXIT);
        (e.below, e.checkKey, e.agreeTicks) = (-3_000, other, 100);
        uint256 exitRule = _create(executor, e);
        assertEq(_view(executor, exitRule).checkPool, otherId, "agrees with the 0.05 % pool");
        _react(FeeMode.Metered);
        _move(key, 300);
        assertEq(_react(FeeMode.Metered).length, 1, "the move fired");
        RuleView memory r = _view(executor, exitRule);
        assertEq(r.actionPool, otherId, "the exit moved with the position");
        assertEq(r.checkPool, PoolId.unwrap(key.toId()), "and its second opinion is now the pool it left");
    }

    // ================================================================ helpers

    /// @dev Moves a pool's price out and back: every pool swung the same way earns fees in proportion to its fee
    ///      tier per unit of liquidity.
    function _swing(PoolKey memory k) internal {
        _move(k, 400);
        _move(k, 0);
    }

    /// @dev One fees check of the rule, as the Watcher's clock would call it, and its outcome.
    function _check(PoolKey memory other, uint64 req, uint256 id, uint8 status, uint8 reason) internal {
        (, int24 t,,) = PM.getSlot0(key.toId());
        (, int24 ot,,) = PM.getSlot0(other.toId());
        _exec(executor, req, id, _view(executor, id).version, tokenId, t, t, ot);
        (uint8 st, uint8 why) = _lastAck();
        assertEq(st, status, "status");
        assertEq(why, reason, "reason");
    }

    /// @dev The Ack the last direct call emitted. Its logs go back into the harness's stream.
    function _lastAck() internal returns (uint8 status, uint8 reason) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool found;
        for (uint256 i; i < logs.length; ++i) {
            _env.pendingLogs.push(logs[i]);
            if (logs[i].emitter == address(executor) && logs[i].topics.length != 0 && logs[i].topics[0] == Ack.selector) {
                (status, reason,) = abi.decode(logs[i].data, (uint8, uint8, uint256));
                found = true;
            }
        }
        assertTrue(found, "acked");
    }

    function _expectBad(RuleInput memory x, uint256 code) internal {
        RuleInput[] memory xs = new RuleInput[](1);
        xs[0] = x;
        Permits memory p;
        vm.expectRevert(abi.encodeWithSelector(BadRule.selector, code));
        vm.prank(user);
        executor.createRules(xs, p);
    }
}
