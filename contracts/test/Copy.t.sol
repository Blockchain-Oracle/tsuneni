// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import "./EngineBase.sol";
import {IV4Router} from "@uniswap/v4-periphery/src/interfaces/IV4Router.sol";
import {PositionInfo, PositionInfoLibrary} from "@uniswap/v4-periphery/src/libraries/PositionInfoLibrary.sol";
import {SystemContract} from "@system/omni/SystemContract.sol";
import {OmniConstants} from "reactive-test-lib/OmniConstants.sol";
import {SubscriptionIndex} from "reactive-test-lib/SubscriptionIndex.sol";
import {CopyExecutor, IRulesFor} from "../src/CopyExecutor.sol";
import {Copier} from "../src/Copier.sol";
import {Copy, FollowInput, Follow, FollowSaved, CopyDone} from "../src/CopyTypes.sol";
import {BadRule, BudgetChanged} from "../src/Types.sol";

interface IUniversalRouterT {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

/// @notice Copy trading through the real loop: a leader's wallet trades or opens a position on the Base Sepolia fork
///         (through the real Universal Router and PositionManager) → the Copier reacts on Reactive's real system
///         contract, metered → the callback proxy delivers to the follow's CopyExecutor → the copy lands in the
///         follower's wallet, with its protection as the follower's own Executor rule. Plus every spam defence.
contract CopyTest is EngineBase {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using PositionInfoLibrary for PositionInfo;

    /// @dev The Universal Router on Base Sepolia whose v4 swap layout matches this repo's v4-periphery. Either
    ///      router settles a v4 swap from the wallet straight to the PoolManager, so its legs are the same.
    address constant ROUTER = 0x492E6456D9528771018DeB9E87ef7750EF184104;

    CopyExecutor copyEx;
    CopyExecutor copyExU;
    Copier copier;
    address leader = makeAddr("tsuneni-test-leader");
    address follower = makeAddr("tsuneni-test-follower");
    uint256 txCount;
    uint256 maxReactionGas;
    Vm.Log[] fed; // what the reactions fed by hand emitted

    function setUp() public override {
        super.setUp();
        assertEq(leader.code.length, 0, "leader has no code on the fork");
        assertEq(follower.code.length, 0, "follower has no code on the fork");
        _switchToChain(BASE);
        copyEx = new CopyExecutor(POSM, PERMIT2, WETH, proxy, IRulesFor(address(executor)), address(0), address(this));
        vm.deal(address(copyEx), 1 ether);
        executor.setCopyExecutor(address(copyEx));
        _registerContract(BASE, address(copyEx));
        _switchToChain(UNI);
        copyExU = new CopyExecutor(POSM, PERMIT2, WETH, proxyU, IRulesFor(address(executorU)), address(0), address(this));
        vm.deal(address(copyExU), 1 ether);
        executorU.setCopyExecutor(address(copyExU));
        _registerContract(UNI, address(copyExU));

        _switchToChain(LASNA);
        uint256[] memory ids = new uint256[](2);
        Copier.Chain[] memory cs = new Copier.Chain[](2);
        (ids[0], ids[1]) = (BASE, UNI);
        // the two "chains" share this fork, so their tokens are the same (t0 plays USDC, t1 WETH)
        cs[0] = Copier.Chain(address(copyEx), address(POSM), address(PM), ROUTER, address(t0), address(t1));
        cs[1] = Copier.Chain(address(copyExU), address(POSM), address(PM), ROUTER, address(t0), address(t1));
        copier = new Copier{value: 50 ether}(ids, cs);
        _registerContract(LASNA, address(copier));
        _switchToChain(BASE);
        copyEx.setCopier(address(copier));
        copyExU.setCopier(address(copier));
        _ready(follower);
        _react(FeeMode.Metered); // the Watcher's and the Copier's own subscriptions
    }

    // ================================================================ copying a position

    function test_copyLp_opensTheLeadersRange_withKeepInRange_thenClosesWithTheLeader() public {
        uint256 fid = _follow(copyEx, follower, _lpFollow());
        _react(FeeMode.Metered); // the Copier mirrors the follow and starts watching the leader's positions
        assertEq(copier.followersOf(BASE, leader, Kinds.COPY_LP).length, 1, "listed under its leader");
        uint256 b0 = t0.balanceOf(follower);
        uint256 b1 = t1.balanceOf(follower);

        uint256 leaderId = _mint(key, leader, -1_200, 1_200, 50e18);
        assertEq(_feed(BASE), 1, "one reaction: the mint");
        CallbackResult[] memory res = _reactUntilQuiescent(FeeMode.Metered, 4);
        assertEq(res.length, 1, "one copy");
        assertTrue(res[0].success, "delivered");
        assertEq(res[0].sender, address(copier), "rvmId injected as the Copier");
        (uint8 status, uint8 why, uint256 copyId,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.DONE, "copied");
        assertEq(why, Reasons.NONE);
        assertEq(copyEx.copyOf(keccak256(abi.encode(fid, leaderId))), copyId, "recorded against the leader's position");
        assertEq(I721(address(POSM)).ownerOf(copyId), follower, "the copy is in the follower's wallet");
        (, PositionInfo info) = POSM.getPoolAndPositionInfo(copyId);
        assertEq(info.tickLower(), -1_200, "the leader's lower tick");
        assertEq(info.tickUpper(), 1_200, "the leader's upper tick");
        assertGt(POSM.getPositionLiquidity(copyId), 0);
        assertLe(b0 - t0.balanceOf(follower), 10e18, "within cap0");
        assertLe(b1 - t1.balanceOf(follower), 10e18, "within cap1");
        assertGt(b0 - t0.balanceOf(follower), 9.9e18, "a cap reached: as much as the caps allow");
        assertEq(t0.balanceOf(address(copyEx)) + t1.balanceOf(address(copyEx)), 0, "the CopyExecutor kept nothing");
        // protection: Keep in range, the follower's own rule on the copy
        uint256[] memory rules = executor.rulesOf(follower);
        assertEq(rules.length, 1, "one protection rule");
        (address ruleOwner,,, RuleView memory v) = executor.getRule(rules[0]);
        assertEq(ruleOwner, follower, "owned by the follower");
        assertEq(v.trigger, Kinds.OUT_OF_RANGE);
        assertEq(v.action, Kinds.RERANGE);
        assertEq(v.tokenId, copyId);

        _leaderBurn(leaderId);
        assertEq(_feed(BASE), 1, "one reaction: the burn");
        res = _reactUntilQuiescent(FeeMode.Metered, 4);
        assertEq(res.length, 1, "one close");
        (status, why, copyId,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.DONE, "closed");
        vm.expectRevert();
        I721(address(POSM)).ownerOf(copyId); // burned with the leader's
        assertApproxEqAbs(t0.balanceOf(follower), b0, 2, "token0 back");
        assertApproxEqAbs(t1.balanceOf(follower), b1, 2, "token1 back");
        assertEq(_view(executor, rules[0]).status, Kinds.STOPPED, "its protection stopped with the position");
        console2.log("copier: most gas in one reaction", maxReactionGas);
    }

    function test_copyLp_skipsAPositionFarFromTheLeadersRange_andAnotherPool() public {
        _follow(copyEx, follower, _lpFollow());
        _react(FeeMode.Metered);
        // a range far below the price: past it by more than maxDrift means the leader opened it at another price
        _mint(key, leader, -12_000, -9_000, 10e18);
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (uint8 status, uint8 why,,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.SKIPPED);
        assertEq(why, Reasons.DRIFT, "drift");
        // the same pair in another pool: not the follow's pool
        PoolKey memory other = PoolKey(key.currency0, key.currency1, 500, 10, IHooks(address(0)));
        PM.initialize(other, TickMath.getSqrtPriceAtTick(0));
        _mint(other, leader, -600, 600, 10e18);
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (status, why,,,) = _lastDone(address(copyEx));
        assertEq(why, Reasons.NOT_YOUR_POOL, "another pool");
        assertEq(executor.rulesOf(follower).length, 0, "no copy, no rule");
    }

    // ================================================================ copying a swap

    function test_copySwap_sellsItsShare_noWorseThanTheLeader_andArmsAnExit() public {
        uint256 fid = _follow(copyEx, follower, _swapFollow());
        _react(FeeMode.Metered);
        uint256 b0 = t0.balanceOf(follower);
        uint256 b1 = t1.balanceOf(follower);

        _leaderSwap(key, true, 4e18); // the leader sells 4 token0 through the Universal Router
        assertEq(_feed(BASE), 2, "two reactions: the leg out, the leg in");
        CallbackResult[] memory res = _reactUntilQuiescent(FeeMode.Metered, 4);
        assertEq(res.length, 1, "one copy, sent on the second leg");
        assertTrue(res[0].success);
        (uint8 status, uint8 why,, uint256 spent, uint256 got) = _lastDone(address(copyEx));
        assertEq(status, Kinds.DONE, "copied");
        assertEq(why, Reasons.NONE);
        assertEq(spent, 2e18, "half the leader's size (shareBps 5,000)");
        assertEq(b0 - t0.balanceOf(follower), 2e18, "sold from the follower's wallet");
        assertEq(t1.balanceOf(follower) - b1, got, "bought into the follower's wallet");
        assertGt(got, 1.95e18, "near the leader's price");
        assertEq(t0.balanceOf(address(copyEx)) + t1.balanceOf(address(copyEx)), 0, "the CopyExecutor kept nothing");
        Follow memory f = copyEx.getFollow(fid);
        assertEq(f.spent0, 2e18, "today's sales counted");
        assertEq(f.doneToday, 1);
        // protection: a sale of what was bought, whichever side comes first, at most what was bought
        uint256[] memory rules = executor.rulesOf(follower);
        assertEq(rules.length, 1, "one protection order");
        RuleView memory v = _view(executor, rules[0]);
        assertEq(v.action, Kinds.SWAP);
        assertEq(v.trigger, Kinds.EITHER);
        assertEq(v.tokenIn, address(t1), "sells the token it bought");
        assertEq(v.limit, got, "no more than this copy bought");
        console2.log("copier: most gas in one reaction", maxReactionGas);
    }

    function test_copySwap_fromBase_landsOnUnichain() public {
        FollowInput memory x = _swapFollow();
        x.sourceChainId = uint64(BASE);
        x.protect = Copy.PROTECT_NONE;
        _follow(copyExU, follower, x);
        _react(FeeMode.Metered);
        assertEq(copier.followersOf(BASE, leader, Kinds.COPY_SWAP).length, 1, "watched where the leader trades");
        uint256 b1 = t1.balanceOf(follower);
        _leaderSwap(key, true, 2e18);
        _feed(BASE);
        CallbackResult[] memory res = _reactUntilQuiescent(FeeMode.Metered, 4);
        assertEq(res.length, 1);
        assertTrue(res[0].success, "delivered on the other chain");
        (uint8 status,,, uint256 spent, uint256 got) = _lastDone(address(copyExU));
        assertEq(status, Kinds.DONE, "copied on Unichain");
        assertEq(spent, 1e18);
        assertEq(t1.balanceOf(follower) - b1, got);
    }

    function test_copySwap_onlyItsSide_andSkipsOffMarketFills() public {
        FollowInput memory x = _swapFollow();
        x.side = Copy.SELLS_1; // only the leader's buys of token0
        x.protect = Copy.PROTECT_NONE;
        _follow(copyEx, follower, x);
        _react(FeeMode.Metered);
        _leaderSwap(key, true, 2e18); // a sale of token0
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (uint8 status, uint8 why,,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.SKIPPED);
        assertEq(why, Reasons.DIRECTION, "the other side");

        // the leader fills at a price far from the follow's pool (its own pool of the same pair): not copied
        PoolKey memory far = PoolKey(key.currency0, key.currency1, 10_000, 200, IHooks(address(0)));
        PM.initialize(far, TickMath.getSqrtPriceAtTick(-6_000));
        _mint(far, bg, -12_000, 0, 100e18);
        _react(FeeMode.Metered); // (the background mint is no leader's)
        uint256 b0 = t0.balanceOf(follower);
        uint256 b1 = t1.balanceOf(follower);
        _leaderSwap(far, false, 1e18); // buys token0 at about 0.55 token1 each, against 1.0 in the follow's pool
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (status, why,,,) = _lastDone(address(copyEx));
        assertEq(why, Reasons.OFF_MARKET, "off-market fill");
        assertEq(t0.balanceOf(follower), b0, "wallet untouched");
        assertEq(t1.balanceOf(follower), b1, "wallet untouched");
    }

    // ================================================================ the Copier's spam defences

    function test_copier_ignoresZeroLegs_andAmbiguousTransactions() public {
        _follow(copyEx, follower, _swapFollow());
        _react(FeeMode.Metered);
        // a stranger moves 0 of the leader's tokens to the PoolManager (no allowance needed for 0)
        vm.prank(makeAddr("tsuneni-test-stranger"));
        t0.transferFrom(leader, address(PM), 0);
        assertEq(_feed(BASE), 1, "it reaches the Copier (and counts against the leader's day)");
        assertEq(_reactUntilQuiescent(FeeMode.Metered, 4).length, 0, "no copy");

        // a liquidity add: two tokens out, nothing in, so no swap
        _mint(key, leader, -600, 600, 5e18);
        _feed(BASE);
        assertTrue(_fedEmitted(address(copier), Copier.Ambiguous.selector), "Ambiguous");
        assertEq(_reactUntilQuiescent(FeeMode.Metered, 4).length, 0, "no copy");
        assertEq(executor.rulesOf(follower).length, 0);
    }

    function test_copier_capsAFranticLeader_thenWatchesAgainTheNextDay() public {
        _switchToChain(LASNA);
        copier.setLimits(3, 1_000, 0.5 ether);
        _switchToChain(BASE);
        _follow(copyEx, follower, _swapFollow());
        _react(FeeMode.Metered);
        address stranger = makeAddr("tsuneni-test-stranger");
        for (uint256 i; i < 4; ++i) {
            vm.prank(stranger);
            t0.transferFrom(leader, address(PM), 0);
            assertEq(_feed(BASE), 1, "heard");
        }
        _react(FeeMode.Metered); // the 4th went over: unsubscribed
        bool capped = _isCapped(leader);
        assertTrue(capped, "capped for the day");
        assertTrue(copier.cronOn(), "the slow cron is on to lift it");
        vm.prank(stranger);
        t0.transferFrom(leader, address(PM), 0);
        assertEq(_feed(BASE), 0, "no longer reaches the Copier: no fuel spent");

        vm.warp(block.timestamp + 1 days);
        _emitCron(1000);
        _react(FeeMode.Metered);
        _react(FeeMode.Metered); // its re-subscriptions apply
        capped = _isCapped(leader);
        assertFalse(capped, "lifted the next day");
        assertFalse(copier.cronOn(), "and the cron goes quiet");
        _leaderSwap(key, true, 2e18);
        _feed(BASE);
        CallbackResult[] memory res = _reactUntilQuiescent(FeeMode.Metered, 4);
        assertEq(res.length, 1, "copied again");
    }

    function test_copier_boundsEachReaction_andSendsTheRestAsCopiesComeBack() public {
        uint256 n = 20;
        address[] memory fs = new address[](n);
        for (uint256 i; i < n; ++i) {
            fs[i] = makeAddr(string.concat("tsuneni-test-follower-", vm.toString(i)));
            _ready(fs[i]);
            FollowInput memory x = _swapFollow();
            x.protect = Copy.PROTECT_NONE;
            if (i == 0) x.expiresAt = uint48(block.timestamp + 1 hours);
            _follow(copyEx, fs[i], x);
        }
        _react(FeeMode.Metered);
        assertEq(copier.followersOf(BASE, leader, Kinds.COPY_SWAP).length, n);
        vm.warp(block.timestamp + 2 hours); // the first follow has expired
        _leaderSwap(key, true, 2e18);
        _feed(BASE);
        assertEq(copier.queued(), 1, "one queue entry for the event, whatever the number of followers");
        assertTrue(copier.cronOn(), "the slow cron backs the queue up");
        CallbackResult[] memory res = _reactUntilQuiescent(FeeMode.Metered, 10);
        assertEq(res.length, n - 1, "every live follower copied once");
        for (uint256 i; i < res.length; ++i) {
            assertTrue(res[i].success);
        }
        for (uint256 i = 1; i < n; ++i) {
            assertEq(t0.balanceOf(fs[i]), 99e18, "each sold its share");
        }
        assertEq(t0.balanceOf(fs[0]), 100e18, "the expired follow was not called");
        assertEq(copier.followersOf(BASE, leader, Kinds.COPY_SWAP).length, n - 1, "and left the list");
        assertEq(copier.queued(), 0, "queue drained");
        assertFalse(copier.cronOn(), "nothing left for the cron");
        console2.log("copier: most gas in one reaction (20 followers)", maxReactionGas);
        assertLt(maxReactionGas, 760_000, "inside Reactive's reaction cap");
    }

    function test_copier_followMirror_staysUnderTheReactionCap() public {
        // the costliest mirror: a swap follow's first listing subscribes to 8 legs (measured as the Watcher's is:
        // `react` alone, against 760k, leaving room under Reactive's 900k for the reaction's own cost)
        _follow(copyEx, follower, _swapFollow());
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 g;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(copyEx) && logs[i].topics[0] == FollowSaved.selector) {
                IReactive.LogRecord memory r = _record(BASE, logs[i], 1, i);
                _switchToChain(LASNA);
                vm.prank(OmniConstants.SYSTEM_ADDR);
                g = gasleft();
                copier.react(r);
                g -= gasleft();
                _switchToChain(BASE);
            } else {
                _env.pendingLogs.push(logs[i]);
            }
        }
        console2.log("copier: follow mirror + 8 subscriptions, gas", g);
        assertGt(g, 0, "mirrored");
        assertLt(g, 760_000, "inside Reactive's reaction cap");
        _react(FeeMode.Metered);
        assertEq(copier.followersOf(BASE, leader, Kinds.COPY_SWAP).length, 1);
    }

    // ================================================================ the CopyExecutor's own checks

    function test_copyExecutor_refusesStrangers_repeats_staleVersions_andHonoursCaps() public {
        FollowInput memory x = _swapFollow();
        x.protect = Copy.PROTECT_NONE;
        x.maxPerDay = 1;
        uint256 fid = _follow(copyEx, follower, x);
        uint32 ver = copyEx.getFollow(fid).v.version;

        bytes32 ev = keccak256("tsuneni-test-event-1");
        vm.expectEmit(true, false, false, true, address(copyEx));
        emit CopyExecutor.CallbackRejected(address(this), ev);
        _copySwap(address(this), fid, ver, ev); // not the Copier

        ev = keccak256("tsuneni-test-event-2");
        vm.expectEmit(true, true, true, true, address(copyEx));
        emit CopyDone(fid, ev, follower, Kinds.SKIPPED, Reasons.RULE_CHANGED, 0, 0, 0);
        _copySwap(address(copier), fid, ver + 1, ev); // a version the follow never had

        ev = keccak256("tsuneni-test-event-3");
        _copySwap(address(copier), fid, ver, ev);
        assertEq(copyEx.getFollow(fid).doneToday, 1, "copied");
        assertLt(t0.balanceOf(follower), 100e18, "sold its share");
        vm.expectEmit(true, true, true, true, address(copyEx));
        emit CopyDone(fid, ev, follower, Kinds.SKIPPED, Reasons.DUPLICATE, 0, 0, 0);
        _copySwap(address(copier), fid, ver, ev); // the same leader event again

        ev = keccak256("tsuneni-test-event-4");
        vm.expectEmit(true, true, true, true, address(copyEx));
        emit CopyDone(fid, ev, follower, Kinds.SKIPPED, Reasons.DAILY_CAP, 0, 0, 0);
        _copySwap(address(copier), fid, ver, ev); // over maxPerDay

        uint256[] memory ids = new uint256[](1);
        ids[0] = fid;
        vm.prank(follower);
        copyEx.pauseFollows(ids, true);
        ev = keccak256("tsuneni-test-event-5");
        vm.expectEmit(true, true, true, true, address(copyEx));
        emit CopyDone(fid, ev, follower, Kinds.SKIPPED, Reasons.RULE_INACTIVE, 0, 0, 0);
        _copySwap(address(copier), fid, ver + 1, ev);
    }

    function test_copyExecutor_emptyBudget_skipsWithoutDebt() public {
        address poor = makeAddr("tsuneni-test-poor");
        _ready(poor);
        FollowInput[] memory xs = new FollowInput[](1);
        xs[0] = _swapFollow();
        vm.prank(poor);
        uint256 fid = copyEx.follow(xs)[0]; // no ETH: no budget
        vm.txGasPrice(1 gwei);
        bytes32 ev = keccak256("tsuneni-test-event-poor");
        vm.expectEmit(true, true, true, true, address(copyEx));
        emit CopyDone(fid, ev, poor, Kinds.SKIPPED, Reasons.BUDGET_EMPTY, 0, 0, 0);
        _copySwap(address(copier), fid, copyEx.getFollow(fid).v.version, ev);
        assertEq(t0.balanceOf(poor), 100e18, "nothing taken");
    }

    function test_follow_refusesBadInputs() public {
        FollowInput memory x = _swapFollow();
        x.leader = follower;
        _expectBad(x, 42); // following yourself
        x = _lpFollow();
        x.sourceChainId = uint64(UNI);
        _expectBad(x, 43); // a position on another chain
        x = _swapFollow();
        x.protect = Copy.PROTECT_KEEP;
        _expectBad(x, 44); // Keep in range on a swap
        x = _swapFollow();
        x.shareBps = 0;
        _expectBad(x, 45);
        x = _lpFollow();
        (x.cap0, x.cap1) = (0, 0);
        _expectBad(x, 45);
        x = _swapFollow();
        x.protect = Copy.PROTECT_EXIT;
        (x.belowTicks, x.aboveTicks) = (0, 0);
        _expectBad(x, 44);
    }

    function test_unfollow_unlistsAndStopsWatchingTheLeader() public {
        uint256 fid = _follow(copyEx, follower, _swapFollow());
        _react(FeeMode.Metered);
        uint256[] memory ids = new uint256[](1);
        ids[0] = fid;
        vm.prank(follower);
        copyEx.unfollow(ids);
        _react(FeeMode.Metered);
        _react(FeeMode.Metered); // the unsubscriptions apply
        assertEq(copier.followersOf(BASE, leader, Kinds.COPY_SWAP).length, 0, "unlisted");
        bool swapsOn = _swapsWatched(leader);
        assertFalse(swapsOn, "no longer watched");
        _leaderSwap(key, true, 2e18);
        assertEq(_feed(BASE), 0, "the leader's trades cost no fuel");
    }

    function test_gasPerCopy() public {
        // the callback gas the Copier asks for (gasFor) must cover these with room
        uint256 lpId = _follow(copyEx, follower, _lpFollow());
        uint256 leaderId = _mint(key, leader, -1_200, 1_200, 50e18);
        uint32 ver = copyEx.getFollow(lpId).v.version;
        vm.prank(proxy);
        uint256 g = gasleft();
        copyEx.copyLp(address(copier), lpId, ver, leaderId, false, keccak256("tsuneni-test-gas-open"));
        g -= gasleft();
        console2.log("copy a position + Keep in range gas", g);
        assertLt(g * 13 / 10, copier.gasFor(Kinds.COPY_LP), "COPY_LP gas limit has 30 % room");
        _leaderBurn(leaderId);
        vm.prank(proxy);
        g = gasleft();
        copyEx.copyLp(address(copier), lpId, ver, leaderId, true, keccak256("tsuneni-test-gas-close"));
        g -= gasleft();
        console2.log("close a copy gas", g);

        uint256 swapId = _follow(copyEx, follower, _swapFollow());
        ver = copyEx.getFollow(swapId).v.version;
        vm.prank(proxy);
        g = gasleft();
        copyEx.copySwap(address(copier), swapId, ver, address(t0), 2e18, address(t1), 2e18, keccak256("tsuneni-test-gas-swap"));
        g -= gasleft();
        console2.log("copy a swap + its exit order gas", g);
        assertLt(g * 13 / 10, copier.gasFor(Kinds.COPY_SWAP), "COPY_SWAP gas limit has 30 % room");
    }

    // ================================================================ the Codex review (4 Dec)

    function test_copyLp_aStrangersDustMintToTheLeader_makesOnlyADustCopy() public {
        _follow(copyEx, follower, _lpFollow());
        _react(FeeMode.Metered);
        uint256 b0 = t0.balanceOf(follower);
        uint256 b1 = t1.balanceOf(follower);
        // anyone can mint a position to any wallet: a stranger gives the leader a dust one in the follow's pool
        uint256 dust = _mintTo(makeAddr("tsuneni-test-stranger"), leader, -1_200, 1_200, 1e9);
        assertEq(I721(address(POSM)).ownerOf(dust), leader);
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (uint8 status,, uint256 copyId,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.DONE, "copied");
        assertLe(POSM.getPositionLiquidity(copyId), POSM.getPositionLiquidity(dust), "never larger than the leader's");
        assertLt(b0 - t0.balanceOf(follower), 1e10, "dust taken, not the caps");
        assertLt(b1 - t1.balanceOf(follower), 1e10, "dust taken, not the caps");
    }

    function test_copyLp_leadersClose_reachesAPausedUnfundedCopy_afterKeepInRangeMovedIt() public {
        _switchToChain(LASNA);
        copier.setMinBudget(BASE, 0.01 ether);
        _switchToChain(BASE);
        uint256 fid = _follow(copyEx, follower, _lpFollow());
        // the copy's protection is the follower's own Executor rule: it runs on their Executor budget
        vm.prank(follower);
        executor.topUp{value: 0.05 ether}();
        _react(FeeMode.Metered);
        uint256 b0 = t0.balanceOf(follower);
        uint256 b1 = t1.balanceOf(follower);
        uint256 leaderId = _mint(key, leader, -1_200, 1_200, 50e18);
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (,, uint256 first,,) = _lastDone(address(copyEx));
        uint256 rule = executor.rulesOf(follower)[0];
        _react(FeeMode.Metered); // the Watcher mirrors the copy's rule
        _react(FeeMode.Metered); // and its subscription to the pool applies

        // the price leaves the range: the copy's Keep in range re-ranges it into a new position
        _move(key, 2_400);
        _reactUntilQuiescent(FeeMode.Metered, 6);
        uint256 second = _view(executor, rule).tokenId;
        assertTrue(second != first, "re-ranged into a new position");
        assertEq(I721(address(POSM)).ownerOf(second), follower);

        // the follower pauses the follow and takes its gas budget back
        uint256[] memory ids = new uint256[](1);
        ids[0] = fid;
        vm.startPrank(follower);
        copyEx.pauseFollows(ids, true);
        copyEx.withdrawBudget(copyEx.budget(follower));
        vm.stopPrank();
        _react(FeeMode.Metered);
        assertEq(copier.followersOf(BASE, leader, Kinds.COPY_LP).length, 1, "a paused position follow stays listed");

        // the leader leaves: the close still reaches the copy, where it is now
        _leaderBurn(leaderId);
        assertEq(_feed(BASE), 1);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (uint8 status,, uint256 closed,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.DONE, "closed");
        assertEq(closed, second, "the re-ranged copy");
        vm.expectRevert();
        I721(address(POSM)).ownerOf(second);
        assertApproxEqRel(t0.balanceOf(follower) + t1.balanceOf(follower), b0 + b1, 0.02e18, "the tokens came home");
    }

    function test_copier_dailyTotal_capsEveryLeaderPastIt() public {
        _switchToChain(LASNA);
        copier.setLimits(60, 2, 0.5 ether);
        _switchToChain(BASE);
        address leader2 = makeAddr("tsuneni-test-leader-2");
        _follow(copyEx, follower, _swapFollow());
        FollowInput memory x = _swapFollow();
        x.leader = leader2;
        _follow(copyEx, follower, x);
        _react(FeeMode.Metered);
        address stranger = makeAddr("tsuneni-test-stranger");
        vm.startPrank(stranger);
        t0.transferFrom(leader, address(PM), 0);
        t0.transferFrom(leader2, address(PM), 0);
        vm.stopPrank();
        _feed(BASE); // two reactions: the day's total
        bool capped = _isCapped(leader);
        assertFalse(capped, "within the day's total");
        vm.startPrank(stranger);
        t0.transferFrom(leader, address(PM), 0);
        t0.transferFrom(leader2, address(PM), 0);
        vm.stopPrank();
        _feed(BASE);
        capped = _isCapped(leader);
        assertTrue(capped, "past the total: the first leader heard is unwatched");
        capped = _isCapped(leader2);
        assertTrue(capped, "and so is the next");
        _react(FeeMode.Metered);
        vm.prank(stranger);
        t0.transferFrom(leader2, address(PM), 0);
        assertEq(_feed(BASE), 0, "spam spread over wallets still stops costing fuel");
    }

    function test_copier_listsAFollowOnlyOnceItsBudgetCoversACopy() public {
        _switchToChain(LASNA);
        copier.setMinBudget(BASE, 0.01 ether);
        _switchToChain(BASE);
        address poor = makeAddr("tsuneni-test-poor");
        _ready(poor);
        FollowInput[] memory xs = new FollowInput[](1);
        xs[0] = _swapFollow();
        xs[0].protect = Copy.PROTECT_NONE;
        vm.prank(poor);
        copyEx.follow(xs); // no ETH: no budget
        _react(FeeMode.Metered);
        assertEq(copier.followersOf(BASE, leader, Kinds.COPY_SWAP).length, 0, "not listed");
        bool swapsOn = _swapsWatched(leader);
        assertFalse(swapsOn, "its leader is not watched for it");
        _leaderSwap(key, true, 2e18);
        assertEq(_feed(BASE), 0, "the leader's trades cost no fuel");

        vm.prank(poor);
        copyEx.topUp{value: 0.05 ether}();
        _react(FeeMode.Metered);
        _react(FeeMode.Metered); // its subscriptions apply
        assertEq(copier.followersOf(BASE, leader, Kinds.COPY_SWAP).length, 1, "listed once the budget arrived");
        _leaderSwap(key, true, 2e18);
        _feed(BASE);
        CallbackResult[] memory res = _reactUntilQuiescent(FeeMode.Metered, 4);
        assertEq(res.length, 1, "copied");
        assertLt(t0.balanceOf(poor), 100e18, "sold its share");
    }

    function test_copier_cronLiftsAFewCapsATick_underTheReactionCap() public {
        _switchToChain(LASNA);
        copier.setLimits(1, 1_000, 0.5 ether);
        _switchToChain(BASE);
        uint256 n = 6;
        address[] memory ls = new address[](n);
        for (uint256 i; i < n; ++i) {
            ls[i] = makeAddr(string.concat("tsuneni-test-leader-", vm.toString(i)));
            FollowInput memory x = _swapFollow();
            x.leader = ls[i];
            _follow(copyEx, follower, x);
        }
        _react(FeeMode.Metered);
        address stranger = makeAddr("tsuneni-test-stranger");
        for (uint256 i; i < n; ++i) {
            vm.startPrank(stranger);
            t0.transferFrom(ls[i], address(PM), 0);
            t0.transferFrom(ls[i], address(PM), 0);
            vm.stopPrank();
            _feed(BASE);
        }
        _react(FeeMode.Metered);
        vm.warp(block.timestamp + 1 days);
        uint256 g = _tick();
        console2.log("copier: a cron tick lifting 4 caps (32 subscriptions), gas", g);
        assertLt(g, 760_000, "inside Reactive's reaction cap");
        uint256 lifted;
        for (uint256 i; i < n; ++i) {
            bool capped = _isCapped(ls[i]);
            if (!capped) ++lifted;
        }
        assertEq(lifted, copier.MAX_LIFTS_PER_TICK(), "a few a tick");
        _tick();
        for (uint256 i; i < n; ++i) {
            bool capped = _isCapped(ls[i]);
            assertFalse(capped, "the rest on the next tick");
        }
    }

    // ================================================================ the Codex review of the fixes (4 Dec)

    function test_copyLp_aGiftWorthLessThanTheFollowersMinimum_copiesNothing() public {
        FollowInput memory x = _lpFollow();
        x.minValue0 = 1e18; // copies worth under 1 t0 (the pool's currency0) are skipped
        _follow(copyEx, follower, x);
        _react(FeeMode.Metered);
        uint256 b0 = t0.balanceOf(follower);
        uint256 b1 = t1.balanceOf(follower);
        _mintTo(makeAddr("tsuneni-test-stranger"), leader, -1_200, 1_200, 1e9);
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (uint8 status, uint8 why,,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.SKIPPED, "skipped");
        assertEq(why, Reasons.TOO_SMALL, "worth less than the minimum");
        assertEq(t0.balanceOf(follower), b0, "nothing taken");
        assertEq(t1.balanceOf(follower), b1, "nothing taken");
        assertEq(executor.rulesOf(follower).length, 0, "no protection rule armed for it: no Watcher fuel spent");

        _mint(key, leader, -1_200, 1_200, 50e18); // the leader's own position, worth far more
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (status,,,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.DONE, "a real position is copied");
    }

    function test_copier_aCappedLeader_isStillHeardClosing_andItsCopyCloses() public {
        _switchToChain(LASNA);
        copier.setLimits(2, 1_000, 0.5 ether);
        _switchToChain(BASE);
        _follow(copyEx, follower, _lpFollow());
        _react(FeeMode.Metered);
        uint256 leaderId = _mint(key, leader, -1_200, 1_200, 50e18);
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (uint8 status,, uint256 copyId,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.DONE, "copied");

        // a stranger floods the leader with mints until the Copier stops hearing them for the day
        address stranger = makeAddr("tsuneni-test-stranger");
        _mintTo(stranger, leader, -1_200, 1_200, 1e9);
        _mintTo(stranger, leader, -1_200, 1_200, 1e9);
        _feed(BASE);
        _react(FeeMode.Metered);
        bool capped = _isCapped(leader);
        assertTrue(capped, "capped for the day");
        _mintTo(stranger, leader, -1_200, 1_200, 1e9);
        assertEq(_feed(BASE), 0, "its mints are no longer heard");

        // the leader leaves: only it can move its position out, so the close is still heard and the copy closes
        _leaderBurn(leaderId);
        assertEq(_feed(BASE), 1, "the close is heard while capped");
        _reactUntilQuiescent(FeeMode.Metered, 4);
        uint256 closed;
        (status,, closed,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.DONE, "closed");
        assertEq(closed, copyId, "the copy");
        vm.expectRevert();
        I721(address(POSM)).ownerOf(copyId);
    }

    function test_copyExecutor_paused_stillClosesACopy_butOpensNone() public {
        _follow(copyEx, follower, _lpFollow());
        _react(FeeMode.Metered);
        uint256 leaderId = _mint(key, leader, -1_200, 1_200, 50e18);
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (,, uint256 copyId,,) = _lastDone(address(copyEx));
        copyEx.setPaused(true);
        _mint(key, leader, -1_200, 1_200, 50e18);
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (uint8 status, uint8 why,,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.SKIPPED);
        assertEq(why, Reasons.PAUSED, "no new copy while paused");
        _leaderBurn(leaderId);
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        uint256 closed;
        (status,, closed,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.DONE, "the close still runs: it only takes the copy home");
        assertEq(closed, copyId);
    }

    function test_copier_aSwapFollowShortOfBudget_leavesItsLeadersList_untilATopUp() public {
        _switchToChain(LASNA);
        copier.setMinBudget(BASE, 0.01 ether);
        _switchToChain(BASE);
        _follow(copyEx, follower, _swapFollow());
        _react(FeeMode.Metered);
        _react(FeeMode.Metered);
        uint256 all = copyEx.budget(follower);
        vm.prank(follower);
        copyEx.withdrawBudget(all);
        _react(FeeMode.Metered);
        _leaderSwap(key, true, 2e18);
        _feed(BASE); // heard once: held, and the follow leaves the list
        _react(FeeMode.Metered);
        assertEq(copier.followersOf(BASE, leader, Kinds.COPY_SWAP).length, 0, "off the list");
        _leaderSwap(key, true, 2e18);
        assertEq(_feed(BASE), 0, "its leader's trades no longer cost fuel");

        vm.prank(follower);
        copyEx.topUp{value: 0.05 ether}();
        _react(FeeMode.Metered);
        _react(FeeMode.Metered);
        assertEq(copier.followersOf(BASE, leader, Kinds.COPY_SWAP).length, 1, "back on the list after the top-up");
        uint256 before = t0.balanceOf(follower);
        _leaderSwap(key, true, 2e18);
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        assertLt(t0.balanceOf(follower), before, "copied again");
    }

    function test_copier_listsTheRestOfAToppedUpOwnersFollows_onTheCron() public {
        _switchToChain(LASNA);
        copier.setMinBudget(BASE, 0.01 ether);
        _switchToChain(BASE);
        address poor = makeAddr("tsuneni-test-poor");
        _ready(poor);
        uint256 n = 12;
        FollowInput[] memory xs = new FollowInput[](n);
        address[] memory ls = new address[](n);
        for (uint256 i; i < n; ++i) {
            ls[i] = makeAddr(string.concat("tsuneni-test-leader-", vm.toString(i)));
            xs[i] = _swapFollow();
            xs[i].leader = ls[i];
            xs[i].protect = Copy.PROTECT_NONE;
        }
        vm.prank(poor);
        copyEx.follow(xs); // no budget: every follow waits
        _react(FeeMode.Metered);
        vm.prank(poor);
        copyEx.topUp{value: 0.05 ether}();
        uint256 g = _reactAlone(address(copyEx), BudgetChanged.selector);
        console2.log("copier: a top-up listing 2 waiting follows, gas", g);
        assertLt(g, 760_000, "inside Reactive's reaction cap");
        uint256 listed = _listed(ls);
        assertEq(listed, copier.MAX_RELISTS_PER_REACTION(), "a few at the top-up");
        assertTrue(copier.cronOn(), "the cron lists the rest");
        uint256 ticks;
        while (_listed(ls) < n) {
            g = _tick();
            assertLt(g, 760_000, "each tick inside the reaction cap");
            assertLe(_listed(ls) - listed, copier.MAX_RELISTS_PER_TICK(), "a few a tick");
            listed = _listed(ls);
            ++ticks;
        }
        console2.log("copier: a cron tick listing 2 waiting follows, gas", g);
        assertEq(ticks, 5, "the other 10, two a tick");
        assertFalse(copier.cronOn(), "and the cron goes quiet");
    }

    function test_copier_aClosePastTheDaysTotal_stillClosesTheCopy() public {
        _switchToChain(LASNA);
        copier.setLimits(60, 2, 0.5 ether); // two reactions a day for every leader together
        _switchToChain(BASE);
        _follow(copyEx, follower, _lpFollow());
        _react(FeeMode.Metered);
        uint256 leaderId = _mint(key, leader, -1_200, 1_200, 50e18);
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (,, uint256 copyId,,) = _lastDone(address(copyEx));
        address stranger = makeAddr("tsuneni-test-stranger");
        _mintTo(stranger, leader, -1_200, 1_200, 1e9);
        _mintTo(stranger, leader, -1_200, 1_200, 1e9);
        _feed(BASE);
        _reactUntilQuiescent(FeeMode.Metered, 4);
        assertTrue(_isCapped(leader), "the day's total is spent");
        _leaderBurn(leaderId);
        assertEq(_feed(BASE), 1, "the close is still heard");
        _reactUntilQuiescent(FeeMode.Metered, 4);
        (uint8 status,, uint256 closed,,) = _lastDone(address(copyEx));
        assertEq(status, Kinds.DONE, "and closes the copy: a stranger's spam can't spend it");
        assertEq(closed, copyId);
    }

    function test_copier_aFollowListedAfterAnEventStarted_neverGetsIt() public {
        uint256 n = 8;
        address[] memory fs = new address[](n);
        uint256[] memory ids = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            fs[i] = makeAddr(string.concat("tsuneni-test-follower-", vm.toString(i)));
            _ready(fs[i]);
            FollowInput memory x = _swapFollow();
            x.protect = Copy.PROTECT_NONE;
            ids[i] = _follow(copyEx, fs[i], x);
        }
        _react(FeeMode.Metered);
        _leaderSwap(key, true, 2e18);
        _feed(BASE); // four copies go out (list indices 7..4); 0..3 wait in the queue
        assertEq(copier.queued(), 1);
        // a newcomer follows (listed last), and an unvisited follower leaves: the newcomer moves into its place
        address late = makeAddr("tsuneni-test-late");
        _ready(late);
        FollowInput memory y = _swapFollow();
        y.protect = Copy.PROTECT_NONE;
        _follow(copyEx, late, y);
        uint256[] memory gone = new uint256[](1);
        gone[0] = ids[1];
        vm.prank(fs[1]);
        copyEx.unfollow(gone);
        _reactUntilQuiescent(FeeMode.Metered, 10);
        assertEq(copier.queued(), 0, "the event finished");
        assertEq(t0.balanceOf(late), 100e18, "the newcomer never got a trade from before it followed");
        assertEq(t0.balanceOf(fs[1]), 100e18, "the one who left was not called");
        for (uint256 i; i < n; ++i) {
            if (i != 1) assertEq(t0.balanceOf(fs[i]), 99e18, "every other follower copied once");
        }
    }

    function _listed(address[] memory ls) internal view returns (uint256 listed) {
        for (uint256 i; i < ls.length; ++i) {
            listed += copier.followersOf(BASE, ls[i], Kinds.COPY_SWAP).length;
        }
    }

    /// @dev Feeds the Copier the one log `topic0` from `emitter` just emitted, measured as the mirror is (`react`
    ///      alone); every other log goes back into the harness's stream.
    function _reactAlone(address emitter, bytes32 topic0) internal returns (uint256 g) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == emitter && logs[i].topics[0] == topic0) {
                IReactive.LogRecord memory r = _record(BASE, logs[i], ++txCount, i);
                _switchToChain(LASNA);
                vm.prank(OmniConstants.SYSTEM_ADDR);
                uint256 before = gasleft();
                copier.react(r);
                g = before - gasleft();
                _switchToChain(BASE);
            } else {
                _env.pendingLogs.push(logs[i]);
            }
        }
    }

    function test_copier_cronTick_liftsCapsAndSendsAQueuedClose_underTheReactionCap() public {
        // the costliest tick: four leaders' caps lifted (each re-subscribed to its mints and 8 token legs) and a
        // queued close sent to four followers, in one reaction
        _switchToChain(LASNA);
        copier.setLimits(1, 1_000, 0.5 ether);
        _switchToChain(BASE);
        address[] memory ls = new address[](4);
        for (uint256 i; i < 4; ++i) {
            ls[i] = makeAddr(string.concat("tsuneni-test-leader-", vm.toString(i)));
            FollowInput memory x = _swapFollow();
            x.leader = ls[i];
            _follow(copyEx, follower, x);
            x = _lpFollow();
            x.leader = ls[i];
            _follow(copyEx, follower, x);
        }
        address big = makeAddr("tsuneni-test-big-leader");
        uint256 bigId = _mintTo(big, big, -1_200, 1_200, 50e18);
        address many = makeAddr("tsuneni-test-many");
        _ready(many);
        FollowInput[] memory xs = new FollowInput[](20);
        for (uint256 i; i < 20; ++i) {
            xs[i] = _lpFollow();
            xs[i].leader = big;
        }
        vm.prank(many);
        copyEx.follow{value: 0.05 ether}(xs);
        _react(FeeMode.Metered);
        address stranger = makeAddr("tsuneni-test-stranger");
        for (uint256 i; i < 4; ++i) {
            vm.startPrank(stranger);
            t0.transferFrom(ls[i], address(PM), 0);
            t0.transferFrom(ls[i], address(PM), 0);
            vm.stopPrank();
            _feed(BASE);
        }
        _react(FeeMode.Metered);
        vm.prank(big);
        I721(address(POSM)).transferFrom(big, stranger, bigId); // the big leader gives its position away: a close for 20 followers
        _feed(BASE);
        assertEq(copier.queued(), 1, "the rest of the close waits");
        vm.warp(block.timestamp + 1 days); // past the queue's age limit: a close is still owed
        uint256 g = _tick();
        console2.log("copier: a cron tick lifting 4 caps and sending a queued close, gas", g);
        assertLt(g, 760_000, "inside Reactive's reaction cap");
        for (uint256 i; i < 4; ++i) {
            bool capped = _isCapped(ls[i]);
            assertFalse(capped, "lifted");
        }
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 sent;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(copier) && logs[i].topics[0] == Copier.CopySent.selector) ++sent;
        }
        assertEq(sent, copier.MAX_SENDS_PER_REACTION(), "the queued close went on, a day later");
    }

    // ================================================================ helpers

    function _ready(address who) internal {
        t0.mint(who, 100e18);
        t1.mint(who, 100e18);
        vm.deal(who, 10 ether);
        vm.startPrank(who);
        t0.approve(address(PERMIT2), type(uint256).max);
        t1.approve(address(PERMIT2), type(uint256).max);
        address[4] memory spenders = [address(copyEx), address(copyExU), address(executor), address(executorU)];
        for (uint256 i; i < 4; ++i) {
            PERMIT2.approve(address(t0), spenders[i], type(uint160).max, type(uint48).max);
            PERMIT2.approve(address(t1), spenders[i], type(uint160).max, type(uint48).max);
            I721(address(POSM)).setApprovalForAll(spenders[i], true);
        }
        vm.stopPrank();
    }

    function _lpFollow() internal view returns (FollowInput memory x) {
        x.action = Kinds.COPY_LP;
        x.payout = Kinds.PAY_BOTH;
        x.slippageBps = 100;
        x.maxDrift = 600;
        x.leader = leader;
        x.pool = key;
        x.cap0 = 10e18;
        x.cap1 = 10e18;
        x.protect = Copy.PROTECT_KEEP;
    }

    function _swapFollow() internal view returns (FollowInput memory x) {
        x.action = Kinds.COPY_SWAP;
        x.slippageBps = 100;
        x.shareBps = 5_000;
        x.maxDrift = 200;
        x.leader = leader;
        x.pool = key;
        x.cap0 = 10e18;
        x.cap1 = 10e18;
        x.protect = Copy.PROTECT_EXIT;
        x.belowTicks = 600;
        x.aboveTicks = 600;
    }

    function _follow(CopyExecutor ex, address who, FollowInput memory x) internal returns (uint256 id) {
        FollowInput[] memory xs = new FollowInput[](1);
        xs[0] = x;
        _switchToChain(ex == copyEx ? BASE : UNI);
        vm.prank(who);
        id = ex.follow{value: 0.05 ether}(xs)[0];
        _switchToChain(BASE);
    }

    function _expectBad(FollowInput memory x, uint256 code) internal {
        FollowInput[] memory xs = new FollowInput[](1);
        xs[0] = x;
        vm.expectRevert(abi.encodeWithSelector(BadRule.selector, code));
        vm.prank(follower);
        copyEx.follow(xs);
    }

    function _copySwap(address rvm, uint256 fid, uint32 ver, bytes32 ev) internal {
        vm.prank(proxy);
        copyEx.copySwap(rvm, fid, ver, address(t0), 2e18, address(t1), 2e18, ev);
    }

    /// @dev The leader sells `amountIn` through the real Universal Router: SETTLE_ALL pays the PoolManager straight
    ///      from the wallet (Permit2), TAKE_ALL pays the wallet straight from the PoolManager.
    function _leaderSwap(PoolKey memory k, bool zeroForOne, uint128 amountIn) internal {
        address tin = Currency.unwrap(zeroForOne ? k.currency0 : k.currency1);
        MockERC20(tin).mint(leader, amountIn);
        vm.startPrank(leader);
        MockERC20(tin).approve(address(PERMIT2), type(uint256).max);
        PERMIT2.approve(tin, ROUTER, type(uint160).max, type(uint48).max);
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(IV4Router.ExactInputSingleParams(k, zeroForOne, amountIn, 0, bytes("")));
        params[1] = abi.encode(zeroForOne ? k.currency0 : k.currency1, uint256(amountIn));
        params[2] = abi.encode(zeroForOne ? k.currency1 : k.currency0, uint256(0));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(
            abi.encodePacked(uint8(Actions.SWAP_EXACT_IN_SINGLE), uint8(Actions.SETTLE_ALL), uint8(Actions.TAKE_ALL)), params
        );
        IUniversalRouterT(ROUTER).execute(abi.encodePacked(uint8(0x10)), inputs, block.timestamp + 60); // V4_SWAP
        vm.stopPrank();
    }

    function _leaderBurn(uint256 id) internal {
        bytes[] memory p = new bytes[](2);
        p[0] = abi.encode(id, uint128(0), uint128(0), bytes(""));
        p[1] = abi.encode(key.currency0, key.currency1, leader);
        vm.prank(leader);
        POSM.modifyLiquidities(
            abi.encode(abi.encodePacked(uint8(Actions.BURN_POSITION), uint8(Actions.TAKE_PAIR)), p), block.timestamp + 60
        );
    }

    /// @dev Hands one transaction's logs from the leader-side contracts (PositionManager, the two tokens) to the
    ///      reactive contracts subscribed to them, as Reactive does: with the transaction's hash and each log's index.
    ///      (The harness gives every log hash 0, and the Copier pairs a swap's legs by hash.) Every other log goes
    ///      back into the harness's stream, in order, for the next `_react`.
    function _feed(uint256 chainId) internal returns (uint256 reactions) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 tx_ = ++txCount;
        for (uint256 i; i < logs.length; ++i) {
            Vm.Log memory l = logs[i];
            if (l.emitter != address(POSM) && l.emitter != address(t0) && l.emitter != address(t1)) {
                _env.pendingLogs.push(l);
                continue;
            }
            IReactive.LogRecord memory r = _record(chainId, l, tx_, i);
            uint256[4] memory topics = [r.topic0, r.topic1, r.topic2, r.topic3];
            address[] memory subs =
                SubscriptionIndex.findSubscribers(_env.subscriptions, chainId, l.emitter, topics, l.topics.length);
            for (uint256 s; s < subs.length; ++s) {
                uint256 g = _trigger(subs[s], r);
                if (g > maxReactionGas) maxReactionGas = g;
                ++reactions;
            }
        }
    }

    function _record(uint256 chainId, Vm.Log memory l, uint256 tx_, uint256 index)
        internal
        view
        returns (IReactive.LogRecord memory r)
    {
        uint256 n = l.topics.length;
        r = IReactive.LogRecord({
            chainId: chainId,
            contractAddress: l.emitter,
            topic0: n > 0 ? uint256(l.topics[0]) : 0,
            topic1: n > 1 ? uint256(l.topics[1]) : 0,
            topic2: n > 2 ? uint256(l.topics[2]) : 0,
            topic3: n > 3 ? uint256(l.topics[3]) : 0,
            data: l.data,
            blockNumber: block.number,
            opCode: n,
            blockHash: 0,
            txHash: uint256(keccak256(abi.encode("tsuneni-test-tx", tx_))),
            logIndex: index
        });
    }

    /// @dev One reaction through the real system contract (metered), on the reactive chain. Its emissions go into
    ///      the harness's stream; a reverted `react` fails the test (its rolled-back emissions would be phantoms).
    function _trigger(address sub, IReactive.LogRecord memory r) internal returns (uint256 gasUsed) {
        uint256 was = block.chainid;
        vm.chainId(LASNA);
        vm.prank(OmniConstants.INJ_ADDR);
        uint256 g = gasleft();
        SystemContract(payable(OmniConstants.SYSTEM_ADDR)).trigger(IReactive(payable(sub)), r);
        gasUsed = g - gasleft();
        vm.chainId(was);
        Vm.Log[] memory out = vm.getRecordedLogs();
        for (uint256 i; i < out.length; ++i) {
            if (out[i].emitter == OmniConstants.SYSTEM_ADDR && out[i].topics[0] == OmniConstants.TOPIC_REACTIVE_CONTRACT_REVERTED) {
                revert("react reverted");
            }
            _env.pendingLogs.push(out[i]);
            fed.push(out[i]);
        }
    }

    function _fedEmitted(address emitter, bytes32 topic0) internal view returns (bool) {
        for (uint256 i; i < fed.length; ++i) {
            if (fed[i].emitter == emitter && fed[i].topics.length != 0 && fed[i].topics[0] == topic0) return true;
        }
        return false;
    }

    /// @dev The last `CopyDone` a CopyExecutor emitted in the harness's last cycles.
    function _lastDone(address ex)
        internal
        view
        returns (uint8 status, uint8 why, uint256 tokenId, uint256 spent, uint256 got)
    {
        Vm.Log[] memory logs = _recordedLogs();
        bool found;
        for (uint256 i = logs.length; i > 0; --i) {
            Vm.Log memory l = logs[i - 1];
            if (l.emitter != ex || l.topics[0] != CopyDone.selector) continue;
            (status, why, tokenId, spent, got) = abi.decode(l.data, (uint8, uint8, uint256, uint256, uint256));
            found = true;
            break;
        }
        assertTrue(found, "a CopyDone");
    }

    /// @dev One cron tick to the Copier, measured as the mirror is: `react` alone.
    function _tick() internal returns (uint256 g) {
        IReactive.LogRecord memory r;
        r.chainId = LASNA;
        r.contractAddress = 0x0000000000000000000000000000000000fffFfF;
        r.topic0 = 0xe20b31294d84c3661ddc8f423abb9c70310d0cf172aa2714ead78029b325e3f4;
        _switchToChain(LASNA);
        vm.prank(OmniConstants.SYSTEM_ADDR);
        g = gasleft();
        copier.react(r);
        g -= gasleft();
        _switchToChain(BASE);
    }

    /// @dev `payer` mints a position in `key` and makes `owner` its owner (PositionManager allows any owner).
    function _mintTo(address payer, address owner, int24 lo, int24 hi, uint256 amount) internal returns (uint256 id) {
        t0.mint(payer, amount);
        t1.mint(payer, amount);
        vm.startPrank(payer);
        t0.approve(address(PERMIT2), type(uint256).max);
        t1.approve(address(PERMIT2), type(uint256).max);
        PERMIT2.approve(address(t0), address(POSM), type(uint160).max, type(uint48).max);
        PERMIT2.approve(address(t1), address(POSM), type(uint160).max, type(uint48).max);
        (uint160 sqrtP,,,) = PM.getSlot0(key.toId());
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            sqrtP, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), amount * 99 / 100, amount * 99 / 100
        );
        bytes[] memory p = new bytes[](2);
        p[0] = abi.encode(key, lo, hi, uint256(liq), type(uint128).max, type(uint128).max, owner, bytes(""));
        p[1] = abi.encode(key.currency0, key.currency1);
        id = POSM.nextTokenId();
        POSM.modifyLiquidities(
            abi.encode(abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR)), p), block.timestamp + 60
        );
        vm.stopPrank();
    }

    function _isCapped(address who) internal view returns (bool capped) {
        (,,,, capped,,,,,,) = copier.leaders(_lk(BASE, who));
    }

    function _swapsWatched(address who) internal view returns (bool on) {
        (,,, on,,,,,,,) = copier.leaders(_lk(BASE, who));
    }

    function _lk(uint256 chainId, address who) internal pure returns (bytes32) {
        return keccak256(abi.encode(chainId, uint256(uint160(who))));
    }
}
