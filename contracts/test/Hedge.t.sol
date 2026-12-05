// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test, Vm} from "forge-std/Test.sol";
import {Kinds, Reasons, Ack, RuleView, RuleSaved} from "../src/Types.sol";
import {HedgeExecutor} from "../src/hyper/HedgeExecutor.sol";
import {HyperAccount} from "../src/hyper/HyperAccount.sol";
import {HyperCore} from "../src/hyper/HyperCore.sol";
import {HyperAccountFactory} from "../src/hyper/HyperAccountFactory.sol";

/// @dev Stands in for CoreWriter at 0x3333…3333: keeps every raw action so a test can read the order back.
contract MockCoreWriter {
    bytes[] internal _actions;
    address[] internal _senders;

    function sendRawAction(bytes calldata data) external {
        _actions.push(data);
        _senders.push(msg.sender);
    }

    function count() external view returns (uint256) {
        return _actions.length;
    }

    function at(uint256 i) external view returns (address, bytes memory) {
        return (_senders[i], _actions[i]);
    }
}

/// @dev Calls `execute` then `pay` in one call, as Reactive's callback proxy does (the owner's attribution lives in
///      transient storage between the two).
contract HedgeProxy {
    function run(address target, bytes calldata data, uint256 fee) external {
        (bool ok, bytes memory out) = target.call(data);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(out, 32), mload(out))
            }
        }
        HedgeExecutor(payable(target)).pay(fee);
    }

    receive() external payable {}
}

/// @notice The hedge on its own, no fork: HyperCore's precompiles are mocked with the shapes and units read live on
///         chain 999 (ETH perp = asset 1, szDecimals 4, mark 1318.60 → 131860), CoreWriter records each order.
contract HedgeTest is Test {
    uint32 constant ETH = 1;
    uint64 constant MARK = 131_860; // 1318.60, 6 - 4 decimals
    int24 constant TICK = -204_480; // ≈ 1318 USDC per ETH on a native ETH/USDC pool (ETH = currency0, 18 vs 6 decimals)
    int24 constant LOWER = -205_480; // ≈ −10 %
    int24 constant UPPER = -203_480; // ≈ +10 %
    uint128 constant LIQ = 7.5e12; // ≈ 0.01 ETH held at TICK
    bytes32 constant POOL = keccak256("base-eth-usdc-0.05");

    HedgeProxy hp = new HedgeProxy();
    address proxy = address(hp);
    address watcher = makeAddr("tsuneni-hedge-watcher");
    address user = makeAddr("tsuneni-hedge-user");
    MockCoreWriter writer;
    HedgeExecutor hx;
    address account;

    function setUp() public {
        vm.etch(HyperCore.CORE_WRITER, address(new MockCoreWriter()).code);
        writer = MockCoreWriter(HyperCore.CORE_WRITER);
        // a STOP byte, so an unmatched precompile read returns nothing and the library reverts instead of guessing
        vm.etch(HyperCore.POSITION, hex"00");
        vm.etch(HyperCore.MARK_PX, hex"00");
        vm.etch(HyperCore.PERP_ASSET_INFO, hex"00");
        // every account has had its first USDC unless a test says otherwise
        vm.etch(HyperCore.CORE_USER_EXISTS, hex"00");
        vm.mockCall(HyperCore.CORE_USER_EXISTS, bytes(""), abi.encode(true));
        vm.mockCall(
            HyperCore.PERP_ASSET_INFO,
            abi.encode(ETH),
            abi.encode(HyperCore.PerpAssetInfo({coin: "ETH", marginTableId: 56, szDecimals: 4, maxLeverage: 25, onlyIsolated: false}))
        );
        _mark(MARK);
        hx = new HedgeExecutor(proxy, watcher, new HyperAccountFactory());
        vm.deal(user, 1 ether);
        vm.prank(user);
        account = hx.openAccount(ETH, 5e6); // the operator may hold at most 0.05 ETH short
        _szi(0);
    }

    function _mark(uint64 px) internal {
        vm.mockCall(HyperCore.MARK_PX, abi.encode(ETH), abi.encode(px));
    }

    function _szi(int64 szi) internal {
        vm.mockCall(
            HyperCore.POSITION,
            abi.encode(account, ETH),
            abi.encode(HyperCore.Position({szi: szi, entryNtl: 0, isolatedRawUsd: 0, leverage: 5, isIsolated: false}))
        );
    }

    struct Order {
        address from;
        uint32 asset;
        bool isBuy;
        uint64 limitPx;
        uint64 sz;
        bool reduceOnly;
        uint8 tif;
    }

    function _order(uint256 i) internal view returns (Order memory o) {
        (address from, bytes memory a) = writer.at(i);
        assertEq(uint8(a[0]), 1, "version");
        assertEq(uint24(bytes3(abi.encodePacked(a[1], a[2], a[3]))), HyperCore.LIMIT_ORDER, "action id");
        bytes memory body = new bytes(a.length - 4);
        for (uint256 k; k < body.length; ++k) body[k] = a[k + 4];
        o.from = from;
        (o.asset, o.isBuy, o.limitPx, o.sz, o.reduceOnly, o.tif,) =
            abi.decode(body, (uint32, bool, uint64, uint64, bool, uint8, uint128));
    }

    function _input(int24 tick) internal pure returns (HedgeExecutor.HedgeInput memory h) {
        h.asset = ETH;
        h.tokenDecimals = 18;
        h.hedgeToken0 = true;
        h.ratioBps = 10_000;
        h.slippageBps = 50;
        h.band = 200; // ≈ 2 %
        h.liquidity = LIQ;
        h.lower = LOWER;
        h.upper = UPPER;
        h.tokenId = 77;
        h.maxSz = 500; // 0.05 ETH
        h.maxPerDay = 48;
        h.interval = 60;
        h.triggerChainId = 8453;
        h.triggerPool = POOL;
        h.tick = tick;
    }

    function _create() internal returns (uint256 id) {
        vm.prank(user);
        id = hx.createHedge{value: 0.1 ether}(_input(TICK));
    }

    function _below(uint256 id) internal view returns (int24 b) {
        (,, b,,,,,,) = hx.stateOf(id);
    }

    function _above(uint256 id) internal view returns (int24 a) {
        (,,, a,,,,,) = hx.stateOf(id);
    }

    function _status(uint256 id) internal view returns (uint8 st) {
        (st,,,,,,,,) = hx.stateOf(id);
    }

    function _exec(uint64 requestId, uint256 id, int24 tick) internal {
        _exec(requestId, id, tick, 0);
    }

    function _exec(uint64 requestId, uint256 id, int24 tick, uint256 fee) internal {
        vm.warp(vm.getBlockTimestamp() + 60); // callbacks come a minute apart (the hedge's interval)
        (, uint32 version,,,,,,,) = hx.stateOf(id);
        hp.run(address(hx), abi.encodeCall(HedgeExecutor.execute, (watcher, requestId, id, version, 77, tick, 0, 0)), fee);
    }

    function test_opens_the_short_at_once() public {
        vm.recordLogs();
        uint256 id = _create();
        Vm.Log[] memory logs = vm.getRecordedLogs();
        RuleView memory v;
        uint64 seq;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(hx) && logs[i].topics[0] == RuleSaved.selector) {
                assertEq(logs[i].topics[1], bytes32(id));
                assertEq(logs[i].topics[2], bytes32(uint256(uint160(user))));
                assertEq(logs[i].topics[3], POOL, "indexed by the Base pool the Watcher listens to");
                (seq, v) = abi.decode(logs[i].data, (uint64, RuleView));
            }
        }
        assertEq(seq, 1);
        assertEq(v.trigger, Kinds.EITHER);
        assertEq(v.action, Kinds.REBALANCE, "recurring to the Watcher: its daily cap and interval apply there too");
        assertEq(v.interval, 60);
        assertEq(v.status, Kinds.ACTIVE);
        assertEq(v.triggerChainId, 8453);
        assertEq(v.triggerPool, POOL);
        assertEq(v.actionPool, POOL);
        assertEq(v.below, TICK - 200);
        assertEq(v.above, TICK + 200);
        uint64 target = hx.targetSize(id, TICK);
        assertGt(target, 90, "about 0.01 ETH");
        assertLt(target, 110);
        assertEq(writer.count(), 1);
        Order memory o = _order(0);
        assertEq(o.from, account, "through the user's own account");
        assertEq(o.asset, ETH);
        assertFalse(o.isBuy, "a short");
        assertEq(o.sz, uint64(target) * 1e4, "size in 1e8");
        assertFalse(o.reduceOnly);
        assertEq(o.tif, HyperCore.TIF_IOC);
        assertEq(o.limitPx, 131_200 * 1e6, "mark less 0.5 %, 5 significant figures, in 1e8");
        (uint8 status,, int24 below, int24 above,,,,,) = hx.stateOf(id);
        assertEq(status, Kinds.ACTIVE);
        assertEq(below, TICK - 200);
        assertEq(above, TICK + 200);
        assertEq(hx.budget(user), 0.1 ether);
    }

    function test_price_falls_shorts_more_and_moves_the_band() public {
        uint256 id = _create();
        uint64 before = hx.targetSize(id, TICK);
        _szi(-int64(before)); // the opening order filled
        int24 fell = TICK - 900; // ETH down ≈ 9 %: the position holds about twice the ETH (a 5 % move on this $13
        // position changes the short by under Hyperliquid's $10 minimum, and is checked without an order)
        uint64 target = hx.targetSize(id, fell);
        assertGt(target, before);
        vm.expectEmit(true, true, false, true, address(hx));
        emit Ack(1, id, Kinds.DONE, Reasons.NONE, 77);
        _exec(1, id, fell);
        Order memory o = _order(1);
        assertFalse(o.isBuy);
        assertEq(o.sz, uint64(target - before) * 1e4);
        assertEq(_below(id), fell - 200);
        assertEq(_above(id), fell + 200);
    }

    function test_out_of_range_above_buys_the_whole_short_back() public {
        uint256 id = _create();
        uint64 before = hx.targetSize(id, TICK);
        _szi(-int64(before));
        int24 rose = UPPER + 100; // all USDC now: nothing to hedge
        assertEq(hx.targetSize(id, rose), 0);
        _exec(1, id, rose);
        Order memory o = _order(1);
        assertTrue(o.isBuy);
        assertTrue(o.reduceOnly, "a buy-back can only shrink the short");
        assertEq(o.sz, uint64(before) * 1e4);
    }

    function test_checks_ack_without_ordering() public {
        uint256 id = _create();
        _szi(-int64(hx.targetSize(id, TICK)));
        // inside the band: the price came back
        vm.expectEmit(true, true, false, true, address(hx));
        emit Ack(1, id, Kinds.SKIPPED, Reasons.PRICE_RETURNED, 77);
        _exec(1, id, TICK + 10);
        // the same request again
        vm.expectEmit(true, true, false, true, address(hx));
        emit Ack(1, id, Kinds.SKIPPED, Reasons.DUPLICATE, 77);
        _exec(1, id, TICK - 500);
        // not the Watcher
        hp.run(address(hx), abi.encodeCall(HedgeExecutor.execute, (makeAddr("someone"), 2, id, 1, 77, TICK - 500, 0, 0)), 0);
        // a move too small to trade (under Hyperliquid's $10): checked, band moved, nothing sent
        vm.expectEmit(true, true, false, true, address(hx));
        emit Ack(3, id, Kinds.SKIPPED, Reasons.UNDER_THRESHOLD, 77);
        _exec(3, id, TICK + 201);
        assertEq(writer.count(), 1, "only the opening order");
        assertEq(_below(id), TICK + 1);
    }

    function test_the_owner_cap_holds() public {
        uint256 id = _create();
        _szi(-int64(hx.targetSize(id, TICK)));
        vm.prank(user);
        HyperAccount(payable(account)).setCap(ETH, 1e6); // the owner allows only 0.01 ETH now
        vm.expectEmit(true, true, false, true, address(hx));
        emit Ack(1, id, Kinds.FAILED, Reasons.ACTION_REVERTED, 77);
        _exec(1, id, TICK - 1500);
        assertEq(writer.count(), 1);
        assertEq(_below(id), TICK - 200, "the band stays until an order goes through");
    }

    function test_owner_switch_off_stops_the_operator() public {
        uint256 id = _create();
        vm.prank(user);
        HyperAccount(payable(account)).setOperator(false);
        _exec(1, id, TICK - 1500);
        assertEq(writer.count(), 1);
        vm.expectRevert(HyperAccount.NotOwner.selector);
        HyperAccount(payable(account)).act(hex"01");
    }

    function test_close_buys_back_and_completes() public {
        uint256 id = _create();
        uint64 short = hx.targetSize(id, TICK);
        _szi(-int64(short));
        vm.prank(user);
        hx.closeHedge(id);
        Order memory o = _order(1);
        assertTrue(o.isBuy);
        assertTrue(o.reduceOnly);
        assertEq(o.sz, uint64(short) * 1e4);
        assertEq(_status(id), Kinds.COMPLETED);
        vm.expectEmit(true, true, false, true, address(hx));
        emit Ack(1, id, Kinds.SKIPPED, Reasons.RULE_INACTIVE, 77);
        _exec(1, id, TICK - 1500);
    }

    function test_pay_charges_the_owner() public {
        uint256 id = _create();
        _szi(-int64(hx.targetSize(id, TICK)));
        uint256 before = proxy.balance;
        _exec(1, id, TICK - 900, 0.001 ether);
        assertEq(proxy.balance - before, 0.001 ether);
        assertEq(hx.budget(user), 0.099 ether);
    }

    function test_held_math_matches_the_range_edges() public view {
        // below the range: all currency0; above: none
        uint256 all0 = hx.tokenHeld(LIQ, LOWER, UPPER, LOWER - 1, true);
        assertEq(all0, hx.tokenHeld(LIQ, LOWER, UPPER, LOWER - 5000, true));
        assertEq(hx.tokenHeld(LIQ, LOWER, UPPER, UPPER, true), 0);
        assertGt(all0, hx.tokenHeld(LIQ, LOWER, UPPER, TICK, true));
        // currency1 mirrors it
        assertEq(hx.tokenHeld(LIQ, LOWER, UPPER, LOWER - 1, false), 0);
        assertGt(hx.tokenHeld(LIQ, LOWER, UPPER, UPPER, false), 0);
    }

    function test_limit_price_rounds_the_safe_way() public pure {
        // a buy rounds up, a sell down, at 5 significant figures
        assertEq(HyperCore.limitPx(131_860, 4, 50, true), 132_520 * 1e6); // 132519.3 → 132520
        assertEq(HyperCore.limitPx(131_860, 4, 50, false), 131_200 * 1e6); // 131200.7 → 131200
        assertEq(HyperCore.limitPx(9_999, 4, 0, true), 9_999 * 1e6); // under 5 digits: unchanged
    }

    function test_one_live_hedge_per_wallet() public {
        _create();
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(HedgeExecutor.BadHedge.selector, uint8(12)));
        hx.createHedge(_input(TICK));
    }

    function test_an_older_request_never_undoes_a_newer_one() public {
        uint256 id = _create();
        uint64 before = hx.targetSize(id, TICK);
        _szi(-int64(before));
        _exec(5, id, TICK - 900); // request 5 acts
        _szi(-int64(hx.targetSize(id, TICK - 900)));
        // request 4, retried after a timeout, arrives late with an older price
        vm.expectEmit(true, true, false, true, address(hx));
        emit Ack(4, id, Kinds.SKIPPED, Reasons.DUPLICATE, 77);
        _exec(4, id, TICK + 900);
        assertEq(writer.count(), 2);
    }

    function test_resync_orders_what_is_missing_and_rearms() public {
        uint256 id = _create();
        // the opening order never filled (no margin yet): the account still shows nothing
        (, uint32 v0,,,,,,,) = hx.stateOf(id);
        vm.warp(vm.getBlockTimestamp() + 15); // past the account's gap between growing orders
        vm.prank(user);
        hx.resync(id);
        Order memory o = _order(1);
        assertFalse(o.isBuy);
        assertEq(o.sz, uint64(hx.targetSize(id, TICK)) * 1e4);
        (, uint32 v1,,,,,,,) = hx.stateOf(id);
        assertEq(v1, v0 + 1, "a new version: the Watcher clears any pause");
    }

    function test_growing_orders_wait_for_the_last_to_land() public {
        _create(); // grew the short this block
        vm.prank(address(hx));
        vm.expectRevert(HyperAccount.TooSoon.selector);
        HyperAccount(payable(account)).order(ETH, false, 131_200 * 1e6, 1e6, false, 1);
        // a reduce-only order is never held back
        vm.prank(address(hx));
        HyperAccount(payable(account)).order(ETH, true, 132_520 * 1e6, 1e6, true, 2);
    }

    function test_no_hedge_before_the_account_is_on_hypercore() public {
        // no USDC has landed yet: HyperCore doesn't know the account, and CoreWriter would drop the opening order
        vm.mockCall(HyperCore.CORE_USER_EXISTS, abi.encode(account), abi.encode(false));
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(HedgeExecutor.BadHedge.selector, uint8(13)));
        hx.createHedge(_input(TICK));
    }

    function test_a_hedge_starts_with_a_bond() public {
        address poor = makeAddr("tsuneni-hedge-poor");
        vm.deal(poor, 1 ether);
        vm.startPrank(poor);
        hx.openAccount(ETH, 5e6);
        vm.expectRevert(HedgeExecutor.InsufficientBudget.selector);
        hx.createHedge{value: 0.001 ether}(_input(TICK));
        vm.stopPrank();
    }
}
