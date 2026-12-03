// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ReactiveTest, FeeMode, CallbackResult} from "reactive-test-lib/ReactiveTest.sol";
import {console2} from "forge-std/console2.sol";
import {Vm} from "forge-std/Vm.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {IEIP712_v4} from "@uniswap/v4-periphery/src/interfaces/IEIP712_v4.sol";
import {Actions} from "@uniswap/v4-periphery/src/libraries/Actions.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {ERC721PermitHash} from "@uniswap/v4-periphery/src/libraries/ERC721PermitHash.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {PermitHash} from "permit2/src/libraries/PermitHash.sol";
import {Executor} from "../src/Executor.sol";
import {Watcher} from "../src/Watcher.sol";
import {PriceMover} from "../src/testnet/PriceMover.sol";
import {DemoMover} from "../src/testnet/DemoMover.sol";
import {TestnetFunder} from "../src/testnet/TestnetFunder.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {Kinds, Reasons, RuleView, RuleInput, Permits, OpenInput, MoveInput, Ack, Arrived} from "../src/Types.sol";

interface I721 {
    function ownerOf(uint256) external view returns (address);
    function setApprovalForAll(address, bool) external;
    function isApprovedForAll(address, address) external view returns (bool);
}

interface IV3NpmT {
    struct MintParams {
        address token0;
        address token1;
        uint24 fee;
        int24 tickLower;
        int24 tickUpper;
        uint256 amount0Desired;
        uint256 amount1Desired;
        uint256 amount0Min;
        uint256 amount1Min;
        address recipient;
        uint256 deadline;
    }

    function createAndInitializePoolIfNecessary(address, address, uint24, uint160) external payable returns (address);
    function mint(MintParams calldata) external payable returns (uint256, uint128, uint256, uint256);
    function approve(address, uint256) external;
    function ownerOf(uint256) external view returns (address);
}

interface ISpokeT {
    function numberOfDeposits() external view returns (uint32);
}

interface IProxyDebt {
    function debt(address) external view returns (uint256);
}

interface ISubscriberOf {
    function subscriber(uint256 tokenId) external view returns (address);
}

/// @dev A token whose transfers to one address can be refused, to make a swap's settle fail on purpose.
contract ToggleToken is MockERC20 {
    address public refused;

    constructor() MockERC20("Toggle", "TGL", 18) {}

    function refuse(address to) external {
        refused = to;
    }

    function transfer(address to, uint256 amount) public override returns (bool) {
        require(to != refused, "refused");
        return super.transfer(to, amount);
    }
}

/// @dev Stands in for the callback proxy: delivers `execute` and then `pay` (capped at the live proxy's 50,000
///      charge gas) in one transaction, as the real proxy does.
contract ProxyLike {
    bool public paid;

    function deliver(address target, bytes calldata payload, uint256 fee) external {
        (bool ok,) = target.call(payload);
        ok;
        (paid,) = target.call{gas: 50_000}(abi.encodeWithSignature("pay(uint256)", fee));
    }

    receive() external payable {}
}

/// @notice Every rule type through the real loop: a Uniswap v4 swap on a Base Sepolia fork → the Watcher reacts
///         through Reactive's real system contract (metered fees) → the callback proxy delivers to the Executor →
///         the action runs in the user's wallet → `pay()` charges the user's budget. Plus the safety skips.
contract EngineTest is ReactiveTest {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint256 constant LASNA = 5_318_007;
    uint256 constant BASE = 84_532;
    uint256 constant UNI = 1_301;
    IPoolManager constant PM = IPoolManager(0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408);
    IPositionManager constant POSM = IPositionManager(0x4B2C77d209D3405F41a037Ec6c77F7F5b8e2ca80);
    IAllowanceTransfer constant PERMIT2 = IAllowanceTransfer(0x000000000022D473030F116dDEE9F6B43aC78BA3);
    address constant WETH = 0x4200000000000000000000000000000000000006;
    address constant SPOKE = 0x82B564983aE7274c86695917BBf8C99ECb6F0F8F; // Across, Base Sepolia
    address constant V3NPM = 0x27F971cb582BF9E50F397e4d29a5C7A34f11faA2; // Uniswap v3, Base Sepolia

    address user;
    uint256 userKey;
    address bg = makeAddr("tsuneni-test-background-lp");
    address proxy;
    address proxyU;
    Executor executor;
    Executor executorU; // the "Unichain" Executor for the cross-chain test (same fork, its own chain id)
    Watcher watcher;
    PriceMover mover;
    MockERC20 t0;
    MockERC20 t1;
    PoolKey key;
    uint256 tokenId;

    function setUp() public {
        vm.createSelectFork(vm.envOr("BASE_SEPOLIA_RPC", string("https://base-sepolia-rpc.publicnode.com")));
        (user, userKey) = makeAddrAndKey("tsuneni-test-user");
        // the well-known test keys carry EIP-7702 sweepers on public testnets: use our own, and check
        assertEq(user.code.length, 0, "test user has no code on the fork");
        _reactiveSetUp(LASNA);
        proxy = _registerChain(BASE);
        proxyU = _registerChain(UNI);
        _switchToChain(BASE);

        MockERC20 a = new MockERC20("A", "A", 18);
        MockERC20 b = new MockERC20("B", "B", 18);
        (t0, t1) = address(a) < address(b) ? (a, b) : (b, a);
        key = PoolKey(Currency.wrap(address(t0)), Currency.wrap(address(t1)), 3000, 60, IHooks(address(0)));
        PM.initialize(key, TickMath.getSqrtPriceAtTick(0));
        _mint(key, bg, -12_000, 12_000, 200_000e18);
        tokenId = _mint(key, user, -600, 600, 1_000e18);

        executor = new Executor(POSM, PERMIT2, WETH, proxy, address(0), address(this), SPOKE, V3NPM);
        vm.deal(address(executor), 1 ether); // the house float
        mover = new PriceMover(PM, IPayable(payable(proxy)));
        mover.setMaxStep(TickMath.MAX_TICK); // tests move pools far; the deployed mover keeps its bound
        t0.mint(address(mover), 100_000e18);
        t1.mint(address(mover), 100_000e18);
        vm.deal(address(mover), 100_000 ether);
        _registerContract(BASE, address(PM));
        _registerContract(BASE, address(executor));

        _switchToChain(UNI);
        executorU = new Executor(POSM, PERMIT2, WETH, proxyU, address(0), address(this), SPOKE, V3NPM);
        vm.deal(address(executorU), 1 ether);
        _registerContract(UNI, address(executorU));

        _switchToChain(LASNA);
        uint256[] memory ids = new uint256[](2);
        address[] memory exs = new address[](2);
        address[] memory pms = new address[](2);
        (ids[0], ids[1]) = (BASE, UNI);
        (exs[0], exs[1]) = (address(executor), address(executorU));
        (pms[0], pms[1]) = (address(PM), address(PM));
        watcher = new Watcher{value: 100 ether}(ids, exs, pms, false);
        _registerContract(LASNA, address(watcher));
        _switchToChain(BASE);
        executor.setWatcher(address(watcher));
        executorU.setWatcher(address(watcher));

        vm.deal(user, 100 ether);
        vm.startPrank(user);
        I721(address(POSM)).setApprovalForAll(address(executor), true);
        I721(address(POSM)).setApprovalForAll(address(executorU), true);
        PERMIT2.approve(address(t0), address(executor), type(uint160).max, type(uint48).max);
        PERMIT2.approve(address(t1), address(executor), type(uint160).max, type(uint48).max);
        vm.stopPrank();
    }

    // ================================================================ the full loop, every rule type

    function test_keepInRange_oneActionNoSelfTrigger() public {
        uint256 id = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        _react(FeeMode.Metered); // mirror
        _move(key, -900);
        CallbackResult[] memory res = _react(FeeMode.Metered);
        assertEq(res.length, 1, "one callback");
        assertTrue(res[0].success, "delivered");
        assertEq(res[0].sender, address(watcher), "rvmId injected as the Watcher");
        RuleView memory v = _view(executor, id);
        assertTrue(v.tokenId != tokenId, "rule follows the new position");
        assertEq(I721(address(POSM)).ownerOf(v.tokenId), user, "new position in the user's wallet");
        assertEq(t0.balanceOf(address(executor)) + t1.balanceOf(address(executor)), 0, "executor holds nothing");
        // regression (2026-12-02 incident): the swap-free range sits inside the buffer, so it must not re-fire
        assertEq(_react(FeeMode.Metered).length, 0, "no second callback");
        assertEq(_react(FeeMode.Metered).length, 0, "still quiet");
        (, uint16 doneToday,,) = executor.getRule(id);
        assertEq(doneToday, 1, "exactly one action");
        assertEq(watcher.inFlightRules().length, 0, "ack cleared in-flight");
        assertEq(IProxyDebt(proxy).debt(address(executor)), 0, "the user's budget paid: no debt");
    }

    function test_reRangeCentred_putsThePriceInside() public {
        RuleInput memory x = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        x.options = Kinds.OPT_SWAP;
        uint256 id = _create(executor, x);
        _move(key, -900);
        uint256 g = gasleft();
        _exec(executor, 50, id, 1, tokenId, -900, -900, 0);
        console2.log("centred re-range gas", g - gasleft());
        RuleView memory v = _view(executor, id);
        (, int24 tick,,) = PM.getSlot0(key.toId());
        assertTrue(v.lower <= tick && tick < v.upper, "the new range is around the price");
        assertEq(v.upper - v.lower, 1_200, "same width");
        uint128 liq = POSM.getPositionLiquidity(v.tokenId);
        assertGt(liq, 0);
        _noLeftovers(executor);
    }

    function test_exitBelow_goesFirst_paysOneToken_stopsSiblings() public {
        RuleInput memory x = _rule(Kinds.BELOW, Kinds.EXIT);
        x.below = -300;
        x.payout = Kinds.PAY_TOKEN1;
        uint256 exitId = _create(executor, x);
        uint256 rangeId = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        _react(FeeMode.Metered);
        uint256 t1Before = t1.balanceOf(user);
        _move(key, -900); // both rules trigger: the exit goes first and locks the position
        CallbackResult[] memory res = _react(FeeMode.Metered);
        assertEq(res.length, 1, "only the exit was called");
        vm.expectRevert();
        I721(address(POSM)).ownerOf(tokenId); // burned
        assertGt(t1.balanceOf(user) - t1Before, 900e18, "paid out as token1");
        assertEq(_view(executor, exitId).status, Kinds.COMPLETED, "exit completed");
        assertEq(_view(executor, rangeId).status, Kinds.STOPPED, "sibling stopped: position closed");
        assertEq(_react(FeeMode.Metered).length, 0, "nothing else fires");
        _noLeftovers(executor);
    }

    function test_exitStillCompletesWhenItsSwapFails() public {
        ToggleToken tg = new ToggleToken();
        bool tgIs0 = address(tg) < address(t1);
        PoolKey memory k = tgIs0
            ? PoolKey(Currency.wrap(address(tg)), Currency.wrap(address(t1)), 3000, 60, IHooks(address(0)))
            : PoolKey(Currency.wrap(address(t1)), Currency.wrap(address(tg)), 3000, 60, IHooks(address(0)));
        PM.initialize(k, TickMath.getSqrtPriceAtTick(0));
        _mint(k, bg, -12_000, 12_000, 10_000e18);
        uint256 pos = _mint(k, user, -600, 600, 100e18);
        RuleInput memory x = _rule(Kinds.ABOVE, Kinds.EXIT);
        // pay out as the other token, so the toggle token has to be sold: that swap's settle will be refused
        (x.above, x.tokenId, x.payout) = (-3_000, pos, tgIs0 ? Kinds.PAY_TOKEN1 : Kinds.PAY_TOKEN0);
        uint256 id = _create(executor, x);
        tg.refuse(address(PM));
        uint256 tgBefore = tg.balanceOf(user);
        vm.expectEmit(true, true, false, true, address(executor));
        emit Ack(60, id, Kinds.DONE, Reasons.SWAP_SKIPPED, pos);
        _exec(executor, 60, id, 1, pos, 0, 0, 0);
        assertGt(tg.balanceOf(user) - tgBefore, 40e18, "both tokens paid out");
        assertEq(_view(executor, id).status, Kinds.COMPLETED, "the exit still completed");
        vm.expectRevert();
        I721(address(POSM)).ownerOf(pos);
        assertEq(tg.balanceOf(address(executor)), 0, "nothing left behind");
    }

    function test_whicheverFirst_exitAbove() public {
        RuleInput memory x = _rule(Kinds.EITHER, Kinds.EXIT);
        (x.below, x.above) = (-1_200, 300);
        uint256 id = _create(executor, x);
        _react(FeeMode.Metered);
        _move(key, 400);
        assertEq(_react(FeeMode.Metered).length, 1);
        assertEq(_view(executor, id).status, Kinds.COMPLETED, "one side fired, the rule is done");
    }

    function test_trailingExit_firesOnRetraceFromTheBest() public {
        RuleInput memory x = _rule(Kinds.TRAILING, Kinds.EXIT);
        x.trail = 300;
        uint256 id = _create(executor, x);
        _react(FeeMode.Metered);
        _move(key, 450); // new best
        assertEq(_react(FeeMode.Metered).length, 0, "rising: no trigger");
        assertEq(watcher.rule(BASE, id).best, 450, "best tracked");
        _move(key, 100); // 100 <= 450 - 300
        assertEq(_react(FeeMode.Metered).length, 1, "retrace fires");
        assertEq(_view(executor, id).status, Kinds.COMPLETED);
    }

    function test_feeCollect_onSchedule_thenWaitsAnInterval() public {
        RuleInput memory x = _rule(Kinds.SCHEDULE, Kinds.COLLECT);
        x.interval = 60;
        uint256 id = _create(executor, x);
        _react(FeeMode.Metered);
        _churn(); // in-range swaps earn the position fees
        _react(FeeMode.Metered);
        vm.warp(block.timestamp + 61);
        uint256 b0 = t0.balanceOf(user);
        uint256 b1 = t1.balanceOf(user);
        _emitCron(1000);
        CallbackResult[] memory res = _react(FeeMode.Metered);
        assertEq(res.length, 1, "the schedule fired on cron");
        assertTrue(t0.balanceOf(user) > b0 || t1.balanceOf(user) > b1, "fees reached the wallet");
        assertEq(I721(address(POSM)).ownerOf(tokenId), user, "position untouched");
        _react(FeeMode.Metered); // ack
        _emitCron(2000);
        assertEq(_react(FeeMode.Metered).length, 0, "not again until the interval passes");
        assertEq(_view(executor, id).lastAt, block.timestamp);
    }

    function test_compound_addsFeesBackToThePosition() public {
        RuleInput memory x = _rule(Kinds.SCHEDULE, Kinds.COMPOUND);
        x.interval = 60;
        uint256 id = _create(executor, x);
        _churn();
        vm.warp(block.timestamp + 61);
        uint128 before = POSM.getPositionLiquidity(tokenId);
        (, int24 tick,,) = PM.getSlot0(key.toId());
        _exec(executor, 900, id, 1, tokenId, tick, tick, 0);
        assertGt(POSM.getPositionLiquidity(tokenId), before, "liquidity grew");
        _noLeftovers(executor);
    }

    function test_collectUnderThreshold_skipsAndReArms() public {
        RuleInput memory x = _rule(Kinds.SCHEDULE, Kinds.COLLECT);
        (x.interval, x.minFees) = (60, 1_000e18);
        uint256 id = _create(executor, x);
        vm.warp(block.timestamp + 61);
        vm.expectEmit(true, true, false, true, address(executor));
        emit Ack(901, id, Kinds.SKIPPED, Reasons.UNDER_THRESHOLD, tokenId);
        _exec(executor, 901, id, 1, tokenId, 0, 0, 0);
        assertEq(_view(executor, id).lastAt, block.timestamp, "re-armed: waits a full interval");
    }

    function test_tokenOrder_sellsOnlyItsLimit() public {
        t0.mint(user, 100e18);
        RuleInput memory x = _order(Kinds.BELOW, address(t0), 10e18);
        x.below = -300;
        uint256 id = _create(executor, x);
        _react(FeeMode.Metered);
        uint256 a0 = t0.balanceOf(user);
        uint256 a1 = t1.balanceOf(user);
        _move(key, -400);
        assertEq(_react(FeeMode.Metered).length, 1);
        RuleView memory v = _view(executor, id);
        assertEq(a0 - t0.balanceOf(user), v.spent, "pulled exactly what was sold");
        assertLe(v.spent, 10e18, "never more than its limit");
        assertGt(t1.balanceOf(user), a1, "proceeds in the wallet");
        assertEq(v.status, Kinds.COMPLETED);
        _noLeftovers(executor);
    }

    /// @dev 2026-12-03: 23 evidence-pack orders acked "done" having sold nothing (no liquidity within their
    ///      slippage), and each was used up. A no-fill now leaves the wallet, the pool's price and the rule as they
    ///      were, and the order fills once there is liquidity.
    function test_tokenOrder_noLiquidityNearThePrice_skipsAndStaysArmed() public {
        PoolKey memory thin = _thinPool();
        t0.mint(user, 100e18);
        RuleInput memory x = _order(Kinds.BELOW, address(t0), 10e18);
        (x.below, x.orderPool, x.triggerPool) = (-300, thin, PoolId.unwrap(key.toId())); // sells in `thin`
        uint256 id = _create(executor, x);
        _react(FeeMode.Metered); // mirror
        uint256 a0 = t0.balanceOf(user);
        uint256 a1 = t1.balanceOf(user);

        _move(key, -400);
        assertEq(_react(FeeMode.Metered).length, 1, "called back");
        (bool found, Vm.Log memory ack) = _findEmitted(address(executor), Ack.selector);
        assertTrue(found, "acked");
        (uint8 status, uint8 reason,) = abi.decode(ack.data, (uint8, uint8, uint256));
        assertEq(status, Kinds.SKIPPED, "skipped, not done");
        assertEq(reason, Reasons.ORDER_NO_FILL);
        RuleView memory v = _view(executor, id);
        assertEq(v.status, Kinds.ACTIVE, "still armed");
        assertEq(v.spent, 0, "nothing counted as sold");
        (, uint16 doneToday,,) = executor.getRule(id);
        assertEq(doneToday, 0, "not counted as a run");
        assertEq(t0.balanceOf(user), a0, "wallet unchanged: token in");
        assertEq(t1.balanceOf(user), a1, "wallet unchanged: token out");
        (, int24 thinTick,,) = PM.getSlot0(thin.toId());
        assertEq(thinTick, 0, "the empty band's price move was undone");
        _noLeftovers(executor);
        _react(FeeMode.Metered); // the Ack reaches the Watcher
        assertEq(watcher.inFlightRules().length, 0, "ack cleared in-flight");

        // liquidity arrives near the price; the next trade on the trigger pool fills the same order
        _mint(thin, bg, -1_000, 1_000, 1_000e18);
        vm.roll(block.number + 100); // past the Watcher's back-off after the skip
        _move(key, -450);
        assertEq(_react(FeeMode.Metered).length, 1, "called again while the trigger holds");
        v = _view(executor, id);
        assertEq(v.status, Kinds.COMPLETED, "filled, then completed");
        assertEq(a0 - t0.balanceOf(user), v.spent, "pulled exactly what was sold");
        assertEq(v.spent, 10e18, "the whole order filled");
        assertGt(t1.balanceOf(user), a1, "proceeds in the wallet");
        _noLeftovers(executor);
    }

    /// @dev Rebalance sells through the same path; on a schedule a no-fill waits a full interval like any run.
    function test_rebalance_noLiquidityNearThePrice_skipsAndWaitsAnInterval() public {
        PoolKey memory thin = _thinPool();
        t0.mint(user, 100e18);
        RuleInput memory x = _rule(Kinds.SCHEDULE, Kinds.REBALANCE);
        (x.tokenId, x.orderPool, x.interval, x.targetBps, x.driftBps, x.amount) = (0, thin, 60, 5_000, 500, 30e18);
        uint256 id = _create(executor, x);
        vm.warp(block.timestamp + 61);
        uint256 a0 = t0.balanceOf(user);
        uint256 a1 = t1.balanceOf(user);
        vm.expectEmit(true, true, false, true, address(executor));
        emit Ack(82, id, Kinds.SKIPPED, Reasons.ORDER_NO_FILL, 0);
        _exec(executor, 82, id, 1, 0, 0, 0, 0);
        RuleView memory v = _view(executor, id);
        assertEq(v.status, Kinds.ACTIVE, "still armed");
        assertEq(v.spent, 0, "nothing counted as sold");
        assertEq(v.lastAt, block.timestamp, "waits a full interval");
        assertEq(t0.balanceOf(user), a0, "wallet unchanged: token in");
        assertEq(t1.balanceOf(user), a1, "wallet unchanged: token out");
        _noLeftovers(executor);
    }

    function test_priceTrigger_onAnotherPool_actsHere() public {
        PoolKey memory other = PoolKey(key.currency0, key.currency1, 500, 10, IHooks(address(0)));
        PM.initialize(other, TickMath.getSqrtPriceAtTick(0));
        _mint(other, bg, -6_000, 6_000, 100_000e18);
        RuleInput memory x = _rule(Kinds.ABOVE, Kinds.EXIT);
        (x.above, x.triggerPool) = (200, PoolId.unwrap(other.toId()));
        uint256 id = _create(executor, x);
        _react(FeeMode.Metered);
        _move(other, 300); // the trigger pool moves; the position's pool doesn't
        assertEq(_react(FeeMode.Metered).length, 1);
        assertEq(_view(executor, id).status, Kinds.COMPLETED);
    }

    function test_chained_secondStepActivatesAfterTheFirst() public {
        RuleInput[] memory xs = new RuleInput[](2);
        xs[0] = _rule(Kinds.ABOVE, Kinds.EXIT);
        (xs[0].above, xs[0].nextIndex) = (300, 2);
        xs[1] = _order(Kinds.BELOW, address(t1), 50e18); // then buy token0 back lower
        xs[1].below = 0;
        uint256[] memory ids = _createMany(executor, xs);
        assertEq(_view(executor, ids[1]).status, Kinds.WAITING, "step 2 waits");
        _react(FeeMode.Metered);
        _move(key, 400);
        assertEq(_react(FeeMode.Metered).length, 1, "step 1 fires");
        assertEq(_view(executor, ids[0]).status, Kinds.COMPLETED);
        assertEq(_view(executor, ids[1]).status, Kinds.ACTIVE, "step 2 activated");
        _react(FeeMode.Metered); // mirror step 2
        _move(key, -100);
        assertEq(_react(FeeMode.Metered).length, 1, "step 2 fires");
        assertEq(_view(executor, ids[1]).status, Kinds.COMPLETED);
    }

    function test_crossChain_basePoolTriggersUnichainPosition() public {
        _switchToChain(UNI);
        PoolKey memory uniPool = PoolKey(key.currency0, key.currency1, 10_000, 200, IHooks(address(0)));
        PM.initialize(uniPool, TickMath.getSqrtPriceAtTick(0));
        _mint(uniPool, bg, -20_000, 20_000, 100_000e18);
        uint256 uniToken = _mint(uniPool, user, -2_000, 2_000, 1_000e18);
        RuleInput memory x = _rule(Kinds.BELOW, Kinds.EXIT);
        (x.below, x.tokenId, x.triggerChainId, x.triggerPool) = (-300, uniToken, BASE, PoolId.unwrap(key.toId()));
        uint256 id = _create(executorU, x);
        _react(FeeMode.Metered); // the Watcher mirrors a Unichain rule watching a Base pool
        _move(key, -400); // a swap on Base
        CallbackResult[] memory res = _react(FeeMode.Metered);
        assertEq(res.length, 1);
        assertEq(res[0].destChainId, UNI, "called back on Unichain");
        assertTrue(res[0].success);
        assertEq(_view(executorU, id).status, Kinds.COMPLETED, "the Unichain position exited");
        vm.expectRevert();
        I721(address(POSM)).ownerOf(uniToken);
    }

    function test_nativeEth_exitAndReRange() public {
        PoolKey memory eth = PoolKey(Currency.wrap(address(0)), key.currency1, 3000, 60, IHooks(address(0)));
        PM.initialize(eth, TickMath.getSqrtPriceAtTick(0));
        _mint(eth, bg, -12_000, 12_000, 10_000e18);
        uint256 a = _mint(eth, user, -600, 600, 10e18);
        uint256 b = _mint(eth, user, -1_200, 1_200, 10e18);
        RuleInput memory x = _rule(Kinds.BELOW, Kinds.EXIT);
        (x.below, x.tokenId, x.payout) = (-300, a, Kinds.PAY_TOKEN0); // everything as ETH
        uint256 exitId = _create(executor, x);
        RuleInput memory y = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        y.tokenId = b;
        uint256 rangeId = _create(executor, y);
        _react(FeeMode.Metered);
        uint256 ethBefore = user.balance;
        uint256 floatBefore = executor.float();
        _move(eth, -1_400);
        assertEq(_react(FeeMode.Metered).length, 2, "both acted");
        assertGt(user.balance - ethBefore, 9e18, "exit paid in native ETH");
        assertEq(_view(executor, exitId).status, Kinds.COMPLETED);
        assertEq(I721(address(POSM)).ownerOf(_view(executor, rangeId).tokenId), user, "native re-range minted");
        assertEq(executor.float(), floatBefore, "no position ETH leaked into the float");
        assertEq(address(executor).balance, executor.float() + executor.totalBudgets(), "ETH fully accounted");
    }

    // ================================================================ safety: skips, charges, debt

    function test_ruleEditedMidFlight_skipsAsChangedAndIsCharged() public {
        uint256 id = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        _move(key, -900);
        RuleInput memory x = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        x.maxDrift = 500;
        vm.prank(user);
        executor.updateRule(id, x); // version 2 while a version-1 request is on its way
        uint256 before = executor.budget(user);
        vm.expectEmit(true, true, false, true, address(executor));
        emit Ack(7, id, Kinds.SKIPPED, Reasons.RULE_CHANGED, tokenId);
        assertTrue(_deliver(executor, 7, id, 1, tokenId, -900, 1e12), "paid within the cap");
        assertEq(executor.budget(user), before - 1e12, "the skip was charged to the user");
    }

    function test_emptyBudget_skipsWithoutExecutorDebt() public {
        uint256 id = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        _react(FeeMode.Metered);
        vm.prank(user);
        executor.withdraw(0.01 ether, user);
        _react(FeeMode.Metered); // the Watcher's budget mirror goes to zero
        _move(key, -900);
        assertEq(_react(FeeMode.Metered).length, 0, "the Watcher doesn't call a rule that can't pay");
        assertEq(IProxyDebt(proxy).debt(address(executor)), 0, "no debt at the real proxy");
        // a request already on its way when the budget emptied: the Executor skips, the float pays, it's owed
        uint256 floatBefore = executor.float();
        vm.expectEmit(true, true, false, true, address(executor));
        emit Ack(12, id, Kinds.SKIPPED, Reasons.BUDGET_EMPTY, tokenId);
        assertTrue(_deliver(executor, 12, id, 1, tokenId, -900, 1e12), "paid within the cap");
        assertEq(executor.owed(user), 1e12, "the user owes it");
        assertEq(executor.float(), floatBefore - 1e12, "the float paid, so the Executor never owes the proxy");
    }

    function test_shortFloat_neverSpendsAnotherUsersBudget() public {
        uint256 id = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        address other = makeAddr("tsuneni-test-other");
        vm.deal(other, 1 ether);
        vm.prank(other);
        executor.topUp{value: 0.5 ether}();
        vm.prank(user);
        executor.withdraw(0.01 ether, user);
        vm.deal(address(executor), executor.totalBudgets()); // no float at all
        _deliver(executor, 70, id, 1, tokenId, 0, 0.01 ether); // a fee the user can't pay and the float can't cover
        assertEq(executor.budget(other), 0.5 ether, "the other user's budget is untouched");
        assertGe(address(executor).balance, executor.totalBudgets(), "budgets stay fully backed");
    }

    function test_extremeValuesAreRefused() public {
        RuleInput memory x = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        x.buffer = type(int24).max; // would overflow the trigger test and block the pool's reactions
        RuleInput[] memory xs = new RuleInput[](1);
        xs[0] = x;
        Permits memory p;
        vm.prank(user);
        vm.expectRevert();
        executor.createRules(xs, p);
    }

    function test_priceTriggeredCollect_waitsItsInterval() public {
        RuleInput memory x = _rule(Kinds.ABOVE, Kinds.COLLECT);
        (x.above, x.interval) = (100, 3_600);
        _create(executor, x);
        _react(FeeMode.Metered);
        _churn();
        _react(FeeMode.Metered);
        vm.warp(block.timestamp + 3_601);
        vm.roll(block.number + 100); // past the backoff from the churn's own (skipped) trigger
        _move(key, 200);
        assertEq(_react(FeeMode.Metered).length, 1, "collects once");
        _react(FeeMode.Metered); // ack
        _move(key, 300);
        _move(key, 250);
        assertEq(_react(FeeMode.Metered).length, 0, "not again within the hour, however often it trades above");
    }

    function test_payFitsTheProxyCapAfterAnExit() public {
        RuleInput memory x = _rule(Kinds.BELOW, Kinds.EXIT);
        (x.below, x.payout) = (-300, Kinds.PAY_TOKEN1);
        uint256 id = _create(executor, x);
        _move(key, -400);
        uint256 before = executor.budget(user);
        assertTrue(_deliver(executor, 13, id, 1, tokenId, -400, 1e12), "pay() within 50,000 gas");
        assertEq(executor.budget(user), before - 1e12);
    }

    function test_driftAndPriceReturnedAndDuplicate() public {
        uint256 id = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        vm.expectEmit(true, true, false, true, address(executor));
        emit Ack(20, id, Kinds.SKIPPED, Reasons.PRICE_RETURNED, tokenId);
        _exec(executor, 20, id, 1, tokenId, 0, 0, 0);
        _move(key, -900);
        vm.expectEmit(true, true, false, true, address(executor));
        emit Ack(21, id, Kinds.SKIPPED, Reasons.DRIFT, tokenId);
        _exec(executor, 21, id, 1, tokenId, -2_000, -2_000, 0);
        vm.expectEmit(true, true, false, true, address(executor));
        emit Ack(21, id, Kinds.SKIPPED, Reasons.DUPLICATE, tokenId);
        _exec(executor, 21, id, 1, tokenId, -900, -900, 0);
    }

    function test_unknownSenderRejected_floatPays() public {
        uint256 id = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        vm.prank(proxy);
        executor.execute(makeAddr("someone-else"), 30, id, 1, tokenId, -900, -900, 0);
        uint256 before = executor.budget(user);
        vm.prank(proxy);
        executor.pay(1e12);
        assertEq(executor.budget(user), before, "not charged to a user");
    }

    function test_revokedPermission_stopsWithTheRealRequestId() public {
        uint256 id = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        vm.prank(user);
        I721(address(POSM)).setApprovalForAll(address(executor), false);
        _move(key, -900);
        vm.expectEmit(true, true, false, true, address(executor));
        emit Ack(31, id, Kinds.SKIPPED, Reasons.NOT_ALLOWED, tokenId);
        _exec(executor, 31, id, 1, tokenId, -900, -900, 0);
        assertEq(_view(executor, id).status, Kinds.STOPPED);
    }

    function test_positionClosedElsewhere_stopsRulesAtOnce() public {
        uint256 id = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        bytes[] memory p = new bytes[](2);
        p[0] = abi.encode(tokenId, uint128(0), uint128(0), bytes(""));
        p[1] = abi.encode(key.currency0, key.currency1, user);
        vm.prank(user);
        POSM.modifyLiquidities(
            abi.encode(abi.encodePacked(uint8(Actions.BURN_POSITION), uint8(Actions.TAKE_PAIR)), p), block.timestamp
        );
        assertEq(_view(executor, id).status, Kinds.STOPPED, "the notifier stopped it");
    }

    function test_poolGuard_watchesOnlyListedPools() public {
        _switchToChain(LASNA);
        watcher.setPaused(true); // the open Watcher steps aside; a guarded one (Mainnet) takes over
        uint256[] memory ids = new uint256[](1);
        address[] memory exs = new address[](1);
        address[] memory pms = new address[](1);
        (ids[0], exs[0], pms[0]) = (BASE, address(executor), address(PM));
        Watcher guarded = new Watcher{value: 10 ether}(ids, exs, pms, true);
        _registerContract(LASNA, address(guarded));
        _switchToChain(BASE);
        executor.setWatcher(address(guarded));
        uint256 id = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        _react(FeeMode.Metered);
        assertEq(guarded.rule(BASE, id).version, 1, "mirrored");
        assertFalse(guarded.rule(BASE, id).listed, "not watched: pool-not-listed");

        bytes32 pool = PoolId.unwrap(key.toId());
        _switchToChain(LASNA);
        guarded.allowPool(BASE, pool, true);
        _switchToChain(BASE);
        uint256[] memory again = new uint256[](1);
        again[0] = id;
        executor.reannounce(again);
        _react(FeeMode.Metered);
        assertTrue(guarded.rule(BASE, id).listed, "listed pool: watched");

        _switchToChain(LASNA);
        guarded.allowPool(BASE, pool, false); // de-listing stops watching at once
        assertFalse(guarded.rule(BASE, id).listed, "de-listed: no longer watched");
        _move(key, -900);
        assertEq(_react(FeeMode.Metered).length, 0, "never called");
    }

    // ================================================================ owner-run

    function test_actNow_exitsWithoutReactive() public {
        RuleInput memory x = _rule(Kinds.BELOW, Kinds.EXIT);
        x.below = -3_000;
        uint256 id = _create(executor, x);
        vm.prank(user);
        executor.actNow(id, true, 0);
        assertEq(_view(executor, id).status, Kinds.COMPLETED);
    }

    function test_moveRange_carriesRules_andClose_paysOneToken() public {
        uint256 id = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        vm.prank(user);
        uint256 moved = executor.moveRange(tokenId, -1_200, 1_200, false, 100, 0, 100);
        RuleView memory v = _view(executor, id);
        assertEq(v.tokenId, moved, "rule carried");
        assertEq(int256(v.lower), -1_200);
        assertEq(int256(v.upper), 1_200);
        uint256 b1 = t1.balanceOf(user);
        vm.prank(user);
        executor.closePosition(moved, Kinds.PAY_TOKEN1, 100, 0, 100);
        assertGt(t1.balanceOf(user) - b1, 1_500e18, "all of it as token1");
        assertEq(_view(executor, id).status, Kinds.STOPPED);
        _noLeftovers(executor);
    }

    function test_openWithRules_signaturesOnly_oneTransaction() public {
        (address fresh, uint256 freshKey) = makeAddrAndKey("tsuneni-test-fresh");
        t0.mint(fresh, 100e18);
        t1.mint(fresh, 100e18);
        vm.deal(fresh, 1 ether);
        vm.startPrank(fresh);
        t0.approve(address(PERMIT2), type(uint256).max); // the one-time token approval
        t1.approve(address(PERMIT2), type(uint256).max);
        vm.stopPrank();

        Permits memory p;
        (p.nftDeadline, p.nftNonce) = (block.timestamp + 600, 1);
        bytes32 d = ERC721PermitHash.hashPermitForAll(address(executor), true, p.nftNonce, p.nftDeadline);
        p.nftSig = _sign(freshKey, IEIP712_v4(address(POSM)).DOMAIN_SEPARATOR(), d);
        p.batch.details = new IAllowanceTransfer.PermitDetails[](2);
        p.batch.details[0] = IAllowanceTransfer.PermitDetails(address(t0), 100e18, uint48(block.timestamp + 3600), 0);
        p.batch.details[1] = IAllowanceTransfer.PermitDetails(address(t1), 100e18, uint48(block.timestamp + 3600), 0);
        (p.batch.spender, p.batch.sigDeadline) = (address(executor), block.timestamp + 600);
        p.batchSig = _sign(freshKey, IEIP712_v4(address(PERMIT2)).DOMAIN_SEPARATOR(), PermitHash.hash(p.batch));

        OpenInput memory o = OpenInput(key, -600, 600, 50e18, 50e18, false, 100, 0, 100);
        RuleInput[] memory xs = new RuleInput[](1);
        xs[0] = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        xs[0].tokenId = 0; // the position this call mints
        vm.prank(fresh);
        (uint256 newId, uint256[] memory ids) = executor.openWithRules{value: 0.01 ether}(o, xs, p);
        assertEq(I721(address(POSM)).ownerOf(newId), fresh);
        assertTrue(I721(address(POSM)).isApprovedForAll(fresh, address(executor)), "permitForAll consumed");
        assertEq(_view(executor, ids[0]).tokenId, newId);
        assertEq(executor.budget(fresh), 0.01 ether);
        _noLeftovers(executor);
    }

    function test_leave_deletesEverythingAndRefunds() public {
        uint256 id = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        uint256 before = user.balance;
        vm.prank(user);
        executor.leave(user);
        assertEq(_view(executor, id).status, Kinds.DELETED);
        assertEq(executor.budget(user), 0);
        assertEq(user.balance - before, 0.01 ether, "budget refunded");
    }

    // ================================================================ generation 4: wait time, gas ceiling, renew, expiry, leave

    function test_waitTime_holdsThenActsOnCron_andClearsWhenThePriceReturns() public {
        RuleInput memory x = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        x.wait = 60;
        uint256 id = _create(executor, x);
        _react(FeeMode.Metered); // mirror
        _move(key, -900);
        assertEq(_react(FeeMode.Metered).length, 0, "no callback while it waits");
        assertEq(watcher.waitingRules().length, 1, "waiting");
        assertTrue(watcher.waitCronOn(), "Cron10 on while something waits");
        _move(key, 0); // the price comes back inside the range during the wait
        assertEq(_react(FeeMode.Metered).length, 0, "nothing sent");
        assertEq(watcher.waitingRules().length, 0, "the wait cleared");
        _move(key, -900);
        _react(FeeMode.Metered);
        assertEq(watcher.waitingRules().length, 1, "waiting again");
        _emitCron(10);
        assertEq(_react(FeeMode.Metered).length, 0, "not before the wait is over");
        vm.warp(block.timestamp + 61);
        _emitCron(20);
        CallbackResult[] memory res = _react(FeeMode.Metered);
        assertEq(res.length, 1, "acted once the wait was over and the price still held");
        assertTrue(res[0].success, "delivered");
        assertTrue(_view(executor, id).tokenId != tokenId, "re-ranged");
        assertEq(watcher.waitingRules().length, 0, "no longer waiting");
        assertFalse(watcher.waitCronOn(), "Cron10 let go once nothing waits");
    }

    function test_gasCeiling_skipsAboveIt_actsBelowIt() public {
        RuleInput memory x = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        x.maxGasPrice = 0.02 gwei; // Base Sepolia runs near 0.006 gwei
        uint256 id = _create(executor, x);
        _move(key, -900);
        vm.txGasPrice(0.05 gwei);
        vm.expectEmit(true, true, false, true, address(executor));
        emit Ack(41, id, Kinds.SKIPPED, Reasons.GAS_TOO_HIGH, tokenId);
        _exec(executor, 41, id, 1, tokenId, -900, -900, 0);
        assertEq(_view(executor, id).tokenId, tokenId, "nothing moved above the ceiling");
        vm.txGasPrice(0.01 gwei);
        _exec(executor, 42, id, 1, tokenId, -900, -900, 0);
        assertTrue(_view(executor, id).tokenId != tokenId, "acted under the ceiling");
    }

    function test_renewExpiry_keepsVersionAndStatus_soAnActionInFlightStillRuns() public {
        RuleInput memory x = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        x.expiresAt = uint48(block.timestamp + 1 days);
        uint256 id = _create(executor, x);
        uint256[] memory ids = new uint256[](1);
        ids[0] = id;
        _move(key, -900); // a version-1 request is on its way
        vm.prank(user);
        executor.renewExpiry(ids, uint48(block.timestamp + 7 days));
        RuleView memory v = _view(executor, id);
        assertEq(v.version, 1, "same version");
        assertEq(v.expiresAt, block.timestamp + 7 days, "only the expiry moved");
        _exec(executor, 43, id, 1, tokenId, -900, -900, 0);
        assertTrue(_view(executor, id).tokenId != tokenId, "the in-flight action ran, not skipped as changed");
        vm.prank(user);
        executor.setRuleActive(id, false);
        vm.prank(user);
        executor.renewExpiry(ids, uint48(block.timestamp + 8 days));
        assertEq(_view(executor, id).status, Kinds.PAUSED, "a paused rule stays paused");
    }

    function test_expiredRule_letsGoOfItsPoolSlot_andRenewingListsItAgain() public {
        RuleInput memory x = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        x.expiresAt = uint48(block.timestamp + 1 hours);
        uint256 id = _create(executor, x);
        _react(FeeMode.Metered);
        bytes32 pid = PoolId.unwrap(key.toId());
        assertEq(watcher.poolRules(BASE, pid).length, 1, "listed");
        vm.warp(block.timestamp + 2 hours);
        _move(key, -900);
        assertEq(_react(FeeMode.Metered).length, 0, "an expired rule doesn't act");
        assertEq(watcher.poolRules(BASE, pid).length, 0, "and holds no slot");
        uint256[] memory ids = new uint256[](1);
        ids[0] = id;
        vm.prank(user);
        executor.renewExpiry(ids, uint48(block.timestamp + 1 days));
        _react(FeeMode.Metered);
        assertEq(watcher.poolRules(BASE, pid).length, 1, "renewed: listed again");
    }

    function test_leave_letsGoOfPositionNotifications_andLaterArrivalsGoToTheWallet() public {
        _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        assertEq(ISubscriberOf(address(POSM)).subscriber(tokenId), address(executor), "subscribed while it has rules");
        vm.prank(user);
        executor.leave(user);
        assertEq(ISubscriberOf(address(POSM)).subscriber(tokenId), address(0), "unsubscribed on leaving");

        _switchToChain(UNI);
        PoolKey memory bpool = PoolKey(key.currency0, key.currency1, 10_000, 200, IHooks(address(0)));
        PM.initialize(bpool, TickMath.getSqrtPriceAtTick(0));
        _mint(bpool, bg, -20_000, 20_000, 100_000e18);
        bytes32 moveId = keccak256("tsuneni-test-move-epoch");
        _register(moveId, bpool, address(t0), 10e18);
        vm.prank(user);
        executorU.leave(user); // leaves before the move arrives
        _arrive(address(t0), 20e18, abi.encode(moveId, user, int24(0)), Reasons.LEFT);
    }

    function test_gas_fullPoolReaction_staysUnderTheReactionBudget() public {
        // a full pool (24 token orders), all crossed by one swap: the heaviest reaction the Watcher can face
        t0.mint(user, 1_000e18);
        RuleInput[] memory xs = new RuleInput[](12);
        for (uint256 i; i < 12; ++i) {
            xs[i] = _order(Kinds.BELOW, address(t0), 1e18);
            xs[i].below = -100 - int24(int256(i));
        }
        _createMany(executor, xs);
        for (uint256 i; i < 12; ++i) xs[i].below = -200 - int24(int256(i));
        _createMany(executor, xs);
        _react(FeeMode.Metered); // mirror all 24
        bytes32 pid = PoolId.unwrap(key.toId());
        assertEq(watcher.poolRules(BASE, pid).length, watcher.MAX_RULES_PER_POOL(), "a full pool");
        IReactive.LogRecord memory log = IReactive.LogRecord({
            chainId: BASE,
            contractAddress: address(PM),
            topic0: uint256(keccak256("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)")),
            topic1: uint256(pid),
            topic2: 0,
            topic3: 0,
            data: abi.encode(int128(0), int128(0), TickMath.getSqrtPriceAtTick(-900), uint128(1), int24(-900), uint24(3000)),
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
        uint256 used = g - gasleft();
        console2.log("full-pool reaction gas (24 rules, 4 sends)", used);
        assertLt(used, 760_000, "inside Reactive's 900k reaction cap with room for the transaction's own cost");
    }

    // ================================================================ generation 4: testnet helpers

    function test_demoMover_cronMovesTheDemoPool_throughReactive() public {
        mover.allow(key, true);
        _switchToChain(LASNA);
        int24[] memory targets = new int24[](2);
        (targets[0], targets[1]) = (-900, 0);
        DemoMover demo = new DemoMover{value: 10 ether}(BASE, address(mover), key, targets);
        _registerContract(LASNA, address(demo));
        _switchToChain(BASE);
        _registerContract(BASE, address(mover)); // the callback's destination
        mover.setDemoMover(address(demo));
        _emitCron(1000);
        CallbackResult[] memory res = _react(FeeMode.Metered);
        if (res.length == 0) res = _react(FeeMode.Metered); // the cron's callback lands in the next cycle
        bool moved;
        for (uint256 i; i < res.length; ++i) {
            if (res[i].recipient == address(mover)) moved = res[i].success;
        }
        assertTrue(moved, "the demo mover's callback was delivered");
        (, int24 tick,,) = PM.getSlot0(key.toId());
        assertEq(tick, -900, "the demo pool moved to the first target");
        assertEq(demo.next(), 1, "the next tick goes to the next target");
        vm.prank(proxy);
        vm.expectRevert(PriceMover.NotAllowed.selector);
        mover.moveByReactive(address(0xBEEF), key, 0); // only the demo mover may move pools by callback
    }

    function test_priceMover_onlyListedPools_boundedStep() public {
        mover.setMaxStep(3_000);
        PoolKey memory other = PoolKey(key.currency0, key.currency1, 500, 10, IHooks(address(0)));
        PM.initialize(other, TickMath.getSqrtPriceAtTick(0));
        vm.expectRevert(PriceMover.NotAllowed.selector);
        mover.moveTo(other, -100);
        mover.allow(key, true);
        vm.expectRevert(PriceMover.TooFar.selector);
        mover.moveTo(key, -5_000);
        mover.moveTo(key, -900);
        (, int24 tick,,) = PM.getSlot0(key.toId());
        assertEq(tick, -900, "a listed pool within the step moves");
    }

    function test_testnetFunder_grantsABatch_operatorOnly() public {
        TestnetFunder funder = new TestnetFunder(address(this), address(t0), address(t1), address(executor));
        t0.mint(address(funder), 10e18);
        t1.mint(address(funder), 10e18);
        vm.deal(address(funder), 1 ether);
        address a = makeAddr("tsuneni-test-try-a");
        address b = makeAddr("tsuneni-test-try-b");
        TestnetFunder.Grant[] memory gs = new TestnetFunder.Grant[](2);
        gs[0] = TestnetFunder.Grant(a, 0.0005 ether, 0.002e18, 5e18, 0.0002 ether);
        gs[1] = TestnetFunder.Grant(b, 0.0005 ether, 0.002e18, 5e18, 0.0002 ether);
        funder.fund(gs);
        assertEq(a.balance, 0.0005 ether, "ETH for gas");
        assertEq(t0.balanceOf(b), 0.002e18, "WETH");
        assertEq(t1.balanceOf(a), 5e18, "USDC");
        assertEq(executor.budget(b), 0.0002 ether, "a gas budget on the Executor");
        vm.prank(a);
        vm.expectRevert(TestnetFunder.NotOperator.selector);
        funder.fund(gs);
    }

    // ================================================================ S03: Move, arrival, Rebalance, v3 → v4

    function test_moveSameChain_carriesRulesToTheNewPool() public {
        PoolKey memory other = PoolKey(key.currency0, key.currency1, 500, 10, IHooks(address(0)));
        PM.initialize(other, TickMath.getSqrtPriceAtTick(0));
        _mint(other, bg, -6_000, 6_000, 100_000e18);
        RuleInput memory x = _rule(Kinds.ABOVE, Kinds.MOVE);
        (x.above, x.orderPool) = (200, other);
        uint256 moveRule = _create(executor, x);
        uint256 rangeRule = _create(executor, _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
        _react(FeeMode.Metered);
        _move(key, 300);
        assertEq(_react(FeeMode.Metered).length, 1, "the move fired");
        bytes32 otherId = PoolId.unwrap(other.toId());
        RuleView memory r = _view(executor, rangeRule);
        assertEq(r.actionPool, otherId, "the rule follows the position to the new pool");
        assertEq(r.triggerPool, otherId);
        assertEq(I721(address(POSM)).ownerOf(r.tokenId), user, "new position in the user's wallet");
        assertEq(_view(executor, moveRule).status, Kinds.COMPLETED);
        _react(FeeMode.Metered); // the Watcher re-lists the carried rule
        assertEq(watcher.poolRules(BASE, otherId).length, 1, "watched on the new pool");
        assertEq(watcher.poolRules(BASE, PoolId.unwrap(key.toId())).length, 0, "and no longer on the old one");
        _noLeftovers(executor);
    }

    function test_moveCrossChain_depositsOnAcross_thenOpensOnArrival() public {
        // chain B (Unichain on this fork): the destination pool and the move, with a rule waiting for it
        _switchToChain(UNI);
        PoolKey memory bpool = PoolKey(key.currency0, key.currency1, 10_000, 200, IHooks(address(0)));
        PM.initialize(bpool, TickMath.getSqrtPriceAtTick(0));
        _mint(bpool, bg, -20_000, 20_000, 100_000e18);
        bytes32 moveId = keccak256("tsuneni-test-move");
        uint256 waiting = _register(moveId, bpool, address(t0), 100e18);
        assertEq(_view(executorU, waiting).status, Kinds.ARRIVAL, "waits for the arrival");
        // chain A (Base): the route, the peer, and the Move rule
        _switchToChain(BASE);
        executor.setPeer(UNI, address(executorU));
        executor.setRoute(UNI, address(t0), address(t0), 1e18, 5_000e18);
        RuleInput memory x = _rule(Kinds.ABOVE, Kinds.MOVE);
        (x.above, x.orderPool, x.destChainId, x.tokenIn, x.maxFeeBps, x.moveId) =
            (200, bpool, UNI, address(t0), 100, moveId);
        uint256 id = _create(executor, x);
        _react(FeeMode.Metered);
        uint32 deposits = ISpokeT(SPOKE).numberOfDeposits();
        uint256 spokeBefore = t0.balanceOf(SPOKE);
        _move(key, 300);
        assertEq(_react(FeeMode.Metered).length, 1, "the move fired on chain A");
        assertEq(ISpokeT(SPOKE).numberOfDeposits(), deposits + 1, "one Across deposit");
        uint256 sent = t0.balanceOf(SPOKE) - spokeBefore;
        assertGt(sent, 900e18, "the whole position went into the bridge token");
        assertEq(_view(executor, id).status, Kinds.COMPLETED);
        vm.expectRevert();
        I721(address(POSM)).ownerOf(tokenId);
        _noLeftovers(executor);
        // the relayer fills on B: the tokens arrive first, then the hook
        _switchToChain(UNI);
        uint256 out = sent * 9_900 / 10_000;
        t0.mint(address(executorU), out);
        (, int24 seen,,) = PM.getSlot0(bpool.toId());
        vm.prank(SPOKE);
        executorU.handleV3AcrossMessage(address(t0), out, address(0xbeef), abi.encode(moveId, user, seen));
        RuleView memory w = _view(executorU, waiting);
        assertEq(w.status, Kinds.ACTIVE, "the waiting rule is active on the new position");
        assertEq(I721(address(POSM)).ownerOf(w.tokenId), user, "opened for the owner on chain B");
        assertEq(t0.balanceOf(address(executorU)) + t1.balanceOf(address(executorU)), 0, "nothing kept on B");
    }

    function test_arrival_neverReverts_singleUse_andTrustsNothing() public {
        _switchToChain(UNI);
        PoolKey memory bpool = PoolKey(key.currency0, key.currency1, 10_000, 200, IHooks(address(0)));
        PM.initialize(bpool, TickMath.getSqrtPriceAtTick(0));
        _mint(bpool, bg, -20_000, 20_000, 100_000e18);
        bytes32 moveId = keccak256("tsuneni-test-move-2");
        _register(moveId, bpool, address(t0), 10e18);
        bytes memory good = abi.encode(moveId, user, int24(0));
        vm.expectRevert(Executor.NotSpokePool.selector);
        executorU.handleV3AcrossMessage(address(t0), 1, address(0), good); // only real fills
        _arrive(address(t1), 20e18, good, Reasons.WRONG_TOKEN);
        _arrive(address(t0), 1e18, good, Reasons.SHORT_AMOUNT);
        _arrive(address(t0), 20e18, abi.encode(keccak256("nobody"), user, int24(0)), Reasons.UNKNOWN_MOVE);
        uint256 kept = executorU.claimable(address(this), address(t0));
        t0.mint(address(executorU), 5e18);
        vm.prank(SPOKE);
        executorU.handleV3AcrossMessage(address(t0), 5e18, address(0), hex"1234"); // unreadable
        assertEq(executorU.claimable(address(this), address(t0)) - kept, 5e18, "kept for the owner to return");
        _arrive(address(t0), 20e18, good, 0); // opens
        _arrive(address(t0), 20e18, good, Reasons.ALREADY_OPENED); // single use
    }

    function test_rebalance_sellsTheExcessWithinItsCap() public {
        t0.mint(user, 100e18);
        RuleInput memory x = _rule(Kinds.SCHEDULE, Kinds.REBALANCE);
        (x.tokenId, x.orderPool, x.interval, x.targetBps, x.driftBps, x.amount) = (0, key, 60, 5_000, 500, 30e18);
        uint256 id = _create(executor, x);
        vm.warp(block.timestamp + 61);
        uint256 b0 = t0.balanceOf(user);
        uint256 b1 = t1.balanceOf(user);
        vm.expectEmit(true, true, false, true, address(executor));
        emit Ack(80, id, Kinds.DONE, 0, 0);
        _exec(executor, 80, id, 1, 0, 0, 0, 0);
        assertEq(b0 - t0.balanceOf(user), 30e18, "sold the overweight token, up to its cap");
        assertGt(t1.balanceOf(user), b1, "bought the other");
        assertEq(_view(executor, id).spent, 30e18);
        _noLeftovers(executor);
    }

    function test_v3ToV4_oneTransaction() public {
        IV3NpmT npm = IV3NpmT(V3NPM);
        npm.createAndInitializePoolIfNecessary(address(t0), address(t1), 3000, TickMath.getSqrtPriceAtTick(0));
        t0.mint(user, 50e18);
        t1.mint(user, 50e18);
        vm.startPrank(user);
        t0.approve(V3NPM, type(uint256).max);
        t1.approve(V3NPM, type(uint256).max);
        (uint256 v3Id,,,) = npm.mint(
            IV3NpmT.MintParams(address(t0), address(t1), 3000, -600, 600, 50e18, 50e18, 0, 0, user, block.timestamp)
        );
        npm.approve(address(executor), v3Id);
        Permits memory p;
        RuleInput[] memory xs = new RuleInput[](1);
        xs[0] = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        xs[0].tokenId = 0;
        (uint256 newId, uint256[] memory ids) =
            executor.moveFromV3(v3Id, 0, 0, OpenInput(key, -1_200, 1_200, 0, 0, false, 100, 0, 100), xs, p);
        vm.stopPrank();
        assertEq(I721(address(POSM)).ownerOf(newId), user, "v4 position in the wallet");
        assertEq(_view(executor, ids[0]).tokenId, newId, "with its rule");
        vm.expectRevert();
        npm.ownerOf(v3Id); // the empty v3 NFT is burned
        _noLeftovers(executor);
    }

    function _register(bytes32 moveId, PoolKey memory bpool, address token, uint256 minAmount)
        internal
        returns (uint256)
    {
        RuleInput[] memory xs = new RuleInput[](1);
        xs[0] = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        (xs[0].tokenId, xs[0].maxDrift) = (0, 2_000);
        Permits memory p;
        vm.prank(user);
        return executorU.registerMove{value: 0.01 ether}(
            moveId, MoveInput(bpool, 1_200, 2_000, token, minAmount, 0, 0), xs, p
        )[0];
    }

    function _arrive(address token, uint256 amount, bytes memory message, uint8 reason) internal {
        MockERC20(token).mint(address(executorU), amount);
        uint256 before = MockERC20(token).balanceOf(user);
        vm.prank(SPOKE);
        executorU.handleV3AcrossMessage(token, amount, address(0), message);
        if (reason == 0) {
            assertLt(MockERC20(token).balanceOf(user) - before, amount / 100, "opened: only dust came back");
        } else {
            assertEq(MockERC20(token).balanceOf(user) - before, amount, "not opened: sent to the owner");
        }
    }

    // ================================================================ gas per action (sets the Watcher's gas)

    function test_gasPerAction() public {
        RuleInput memory r = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        uint256 rr = _create(executor, r);
        _move(key, -900);
        console2.log("re-range  gas", _gas(executor, 40, rr, tokenId, -900));

        uint256 pos = _mint(key, user, -2_400, 2_400, 1_000e18);
        RuleInput memory e = _rule(Kinds.BELOW, Kinds.EXIT);
        (e.below, e.tokenId, e.payout) = (-300, pos, Kinds.PAY_TOKEN1);
        uint256 ex = _create(executor, e);
        console2.log("exit+swap gas", _gas(executor, 41, ex, pos, -900));

        uint256 pos2 = _mint(key, user, -2_400, 2_400, 1_000e18);
        RuleInput memory c = _rule(Kinds.SCHEDULE, Kinds.COLLECT);
        (c.interval, c.tokenId) = (60, pos2);
        uint256 co = _create(executor, c);
        RuleInput memory k = _rule(Kinds.SCHEDULE, Kinds.COMPOUND);
        (k.interval, k.tokenId, k.options) = (60, pos2, Kinds.OPT_SWAP);
        uint256 cp = _create(executor, k);
        _churn();
        vm.warp(block.timestamp + 61);
        (, int24 t,,) = PM.getSlot0(key.toId());
        console2.log("collect   gas", _gas(executor, 42, co, pos2, t));
        _churn();
        (, t,,) = PM.getSlot0(key.toId());
        console2.log("compound  gas", _gas(executor, 43, cp, pos2, t));

        t0.mint(user, 100e18);
        RuleInput memory o = _order(Kinds.BELOW, address(t0), 10e18);
        o.below = 10_000;
        uint256 od = _create(executor, o);
        (, t,,) = PM.getSlot0(key.toId());
        console2.log("order     gas", _gas(executor, 44, od, 0, t));
        RuleInput memory nf = _order(Kinds.BELOW, address(t0), 10e18);
        (nf.below, nf.orderPool) = (10_000, _thinPool());
        console2.log("order     gas (no fill: undone, tokens back)", _gas(executor, 48, _create(executor, nf), 0, 0));

        PoolKey memory other = PoolKey(key.currency0, key.currency1, 500, 10, IHooks(address(0)));
        PM.initialize(other, TickMath.getSqrtPriceAtTick(t));
        _mint(other, bg, (t / 10) * 10 - 6_000, (t / 10) * 10 + 6_000, 100_000e18);
        uint256 pos3 = _mint(key, user, -2_400, 2_400, 1_000e18);
        RuleInput memory mv = _rule(Kinds.ABOVE, Kinds.MOVE);
        (mv.above, mv.tokenId, mv.orderPool) = (-10_000, pos3, other);
        uint256 mid = _create(executor, mv);
        (, int24 ot,,) = PM.getSlot0(other.toId());
        vm.prank(proxy);
        uint256 g = gasleft();
        executor.execute(address(watcher), 45, mid, 1, pos3, t, t, ot);
        console2.log("move      gas (same chain)", g - gasleft());

        executor.setPeer(UNI, address(executorU));
        executor.setRoute(UNI, address(t0), address(t0), 1, 1e30);
        uint256 pos4 = _mint(key, user, -2_400, 2_400, 1_000e18);
        RuleInput memory mx = _rule(Kinds.ABOVE, Kinds.MOVE);
        (mx.above, mx.tokenId, mx.orderPool, mx.destChainId, mx.tokenIn, mx.maxFeeBps, mx.moveId) =
            (-10_000, pos4, other, UNI, address(t0), 100, keccak256("gas"));
        uint256 xid = _create(executor, mx);
        (, t,,) = PM.getSlot0(key.toId());
        vm.prank(proxy);
        g = gasleft();
        executor.execute(address(watcher), 46, xid, 1, pos4, t, t, 0);
        console2.log("move      gas (cross-chain, Across deposit)", g - gasleft());

        t0.mint(user, 100e18);
        RuleInput memory rb = _rule(Kinds.SCHEDULE, Kinds.REBALANCE);
        (rb.tokenId, rb.orderPool, rb.interval, rb.targetBps, rb.driftBps) = (0, key, 60, 5_000, 500);
        uint256 rid = _create(executor, rb);
        vm.warp(block.timestamp + 61);
        (, t,,) = PM.getSlot0(key.toId());
        console2.log("rebalance gas", _gas(executor, 47, rid, 0, t));
    }

    // ================================================================ helpers

    function _rule(uint8 trigger, uint8 action) internal view returns (RuleInput memory x) {
        x.trigger = trigger;
        x.action = action;
        x.slippageBps = 100;
        x.maxDrift = 300;
        x.tokenId = tokenId;
    }

    function _order(uint8 trigger, address tokenIn, uint128 limit) internal view returns (RuleInput memory x) {
        x = _rule(trigger, Kinds.SWAP);
        (x.tokenId, x.orderPool, x.tokenIn, x.limit) = (0, key, tokenIn, limit);
    }

    /// @dev A pool at tick 0 whose only liquidity sits above the price: selling token0 (the price falls) finds
    ///      nothing within any order's slippage.
    function _thinPool() internal returns (PoolKey memory thin) {
        thin = PoolKey(key.currency0, key.currency1, 900, 10, IHooks(address(0)));
        PM.initialize(thin, TickMath.getSqrtPriceAtTick(0));
        _mint(thin, bg, 1_000, 2_000, 1_000e18);
    }

    function _create(Executor ex, RuleInput memory x) internal returns (uint256) {
        RuleInput[] memory xs = new RuleInput[](1);
        xs[0] = x;
        return _createMany(ex, xs)[0];
    }

    function _createMany(Executor ex, RuleInput[] memory xs) internal returns (uint256[] memory) {
        Permits memory p;
        vm.prank(user);
        return ex.createRules{value: 0.01 ether}(xs, p);
    }

    function _view(Executor ex, uint256 id) internal view returns (RuleView memory v) {
        (,,, v) = ex.getRule(id);
    }

    function _move(PoolKey memory k, int24 target) internal {
        _switchToChain(BASE);
        if (!mover.allowed(PoolId.unwrap(k.toId()))) mover.allow(k, true);
        mover.moveTo(k, target);
    }

    /// @dev Swaps back and forth inside the user's range so the position earns fees.
    function _churn() internal {
        _move(key, -400);
        _move(key, 400);
        _move(key, 0);
    }

    function _exec(Executor ex, uint64 req, uint256 id, uint32 ver, uint256 tok, int24 trig, int24 act, int24 best)
        internal
    {
        vm.prank(ex == executor ? proxy : proxyU);
        ex.execute(address(watcher), req, id, ver, tok, trig, act, best);
    }

    function _gas(Executor ex, uint64 req, uint256 id, uint256 tok, int24 tick) internal returns (uint256 used) {
        vm.prank(proxy);
        uint256 g = gasleft();
        ex.execute(address(watcher), req, id, 1, tok, tick, tick, 0);
        used = g - gasleft();
    }

    /// @dev Replace the harness proxy with ProxyLike so execute and pay share one transaction.
    function _deliver(Executor ex, uint64 req, uint256 id, uint32 ver, uint256 tok, int24 tick, uint256 fee)
        internal
        returns (bool)
    {
        if (proxy.code.length != address(new ProxyLike()).code.length) vm.etch(proxy, address(new ProxyLike()).code);
        ProxyLike(payable(proxy)).deliver(
            address(ex),
            abi.encodeCall(Executor.execute, (address(watcher), req, id, ver, tok, tick, tick, int24(0))),
            fee
        );
        return ProxyLike(payable(proxy)).paid();
    }

    function _noLeftovers(Executor ex) internal view {
        assertEq(t0.balanceOf(address(ex)) + t1.balanceOf(address(ex)), 0, "the executor kept no tokens");
    }

    function _sign(uint256 pk, bytes32 domain, bytes32 structHash) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, keccak256(abi.encodePacked("\x19\x01", domain, structHash)));
        return abi.encodePacked(r, s, v);
    }

    function _mint(PoolKey memory k, address to, int24 lo, int24 hi, uint256 amount) internal returns (uint256 id) {
        bool native = Currency.unwrap(k.currency0) == address(0);
        if (native) vm.deal(to, to.balance + amount);
        else MockERC20(Currency.unwrap(k.currency0)).mint(to, amount);
        MockERC20(Currency.unwrap(k.currency1)).mint(to, amount);
        vm.startPrank(to);
        if (!native) {
            MockERC20(Currency.unwrap(k.currency0)).approve(address(PERMIT2), type(uint256).max);
            PERMIT2.approve(Currency.unwrap(k.currency0), address(POSM), type(uint160).max, type(uint48).max);
        }
        MockERC20(Currency.unwrap(k.currency1)).approve(address(PERMIT2), type(uint256).max);
        PERMIT2.approve(Currency.unwrap(k.currency1), address(POSM), type(uint160).max, type(uint48).max);
        (uint160 sqrtP,,,) = PM.getSlot0(k.toId());
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            sqrtP, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), amount * 99 / 100, amount * 99 / 100
        );
        bytes[] memory p = new bytes[](native ? 3 : 2);
        p[0] = abi.encode(k, lo, hi, uint256(liq), type(uint128).max, type(uint128).max, to, bytes(""));
        p[1] = abi.encode(k.currency0, k.currency1);
        bytes memory actions = abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR));
        if (native) {
            p[2] = abi.encode(k.currency0, to);
            actions = abi.encodePacked(actions, uint8(Actions.SWEEP));
        }
        id = POSM.nextTokenId();
        POSM.modifyLiquidities{value: native ? amount : 0}(abi.encode(actions, p), block.timestamp + 60);
        vm.stopPrank();
    }
}
