// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ReactiveTest, FeeMode, CallbackResult} from "reactive-test-lib/ReactiveTest.sol";
import {console2} from "forge-std/console2.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {Actions} from "@uniswap/v4-periphery/src/libraries/Actions.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {Executor} from "../src/Executor.sol";
import {Watcher} from "../src/Watcher.sol";
import {PriceMover} from "../src/testnet/PriceMover.sol";

interface I721 {
    function ownerOf(uint256) external view returns (address);
    function setApprovalForAll(address, bool) external;
}

/// @dev Stands in for the callback proxy in the focused tests: delivers `execute` and then `pay` (capped at the
///      live proxy's 50,000 charge gas) in one transaction, as the real proxy does.
contract ProxyLike {
    bool public paid;

    function deliver(address target, bytes calldata payload, uint256 fee) external {
        (bool ok,) = target.call(payload);
        ok;
        (paid,) = target.call{gas: 50_000}(abi.encodeWithSignature("pay(uint256)", fee));
    }

    receive() external payable {}
}

interface IProxyDebt {
    function debt(address) external view returns (uint256);
}

/// @notice The whole judged loop in one test: a real swap on Uniswap v4 (Base Sepolia fork) → the Watcher reacts
///         through Reactive's real system contract → the callback proxy delivers to the Executor with real metered
///         fees → the position is re-ranged in the user's wallet → `pay()` charges the user's budget.
contract LoopTest is ReactiveTest {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint256 constant LASNA = 5_318_007;
    uint256 constant BASE_SEPOLIA = 84_532;
    IPoolManager constant PM = IPoolManager(0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408);
    IPositionManager constant POSM = IPositionManager(0x4B2C77d209D3405F41a037Ec6c77F7F5b8e2ca80);
    IAllowanceTransfer constant PERMIT2 = IAllowanceTransfer(0x000000000022D473030F116dDEE9F6B43aC78BA3);
    uint64 constant CALLBACK_GAS = 1_000_000;

    address user = makeAddr("user");
    address bg = makeAddr("background-lp");
    address proxy;
    Executor executor;
    Watcher watcher;
    PriceMover mover;
    MockERC20 t0;
    MockERC20 t1;
    PoolKey key;
    uint256 tokenId;
    uint256 ruleId;

    function setUp() public {
        vm.createSelectFork(vm.envOr("BASE_SEPOLIA_RPC", string("https://base-sepolia-rpc.publicnode.com")));
        _reactiveSetUp(LASNA);
        proxy = _registerChain(BASE_SEPOLIA);
        _switchToChain(BASE_SEPOLIA);

        MockERC20 a = new MockERC20("A", "A", 18);
        MockERC20 b = new MockERC20("B", "B", 18);
        (t0, t1) = address(a) < address(b) ? (a, b) : (b, a);
        key = PoolKey(Currency.wrap(address(t0)), Currency.wrap(address(t1)), 3000, 60, IHooks(address(0)));
        PM.initialize(key, TickMath.getSqrtPriceAtTick(0));
        _mint(bg, -12_000, 12_000, 200_000e18);
        tokenId = _mint(user, -600, 600, 1_000e18);

        executor = new Executor(POSM, PERMIT2, proxy, address(0), address(this));
        mover = new PriceMover(PM);
        t0.mint(address(mover), 50_000e18);
        t1.mint(address(mover), 50_000e18);
        _registerContract(BASE_SEPOLIA, address(PM));
        _registerContract(BASE_SEPOLIA, address(executor));

        _switchToChain(LASNA);
        watcher = new Watcher{value: 50 ether}(BASE_SEPOLIA, address(executor), address(PM), CALLBACK_GAS, 60);
        _registerContract(LASNA, address(watcher));
        _switchToChain(BASE_SEPOLIA);
        executor.setWatcher(address(watcher));

        vm.deal(user, 1 ether);
        vm.startPrank(user);
        I721(address(POSM)).setApprovalForAll(address(executor), true);
        Executor.RuleInput[] memory inputs = new Executor.RuleInput[](1);
        inputs[0] = Executor.RuleInput({kind: 1, tokenId: tokenId, maxDrift: 200, slippageBps: 100, buffer: 0, maxPerDay: 0});
        ruleId = executor.createRules{value: 0.01 ether}(inputs, Executor.PermitForAll(0, 0, ""))[0];
        vm.stopPrank();
    }

    function test_fullLoop_reRangesInTheUsersWallet() public {
        // The Watcher mirrors the rule and the budget, and starts watching the pool.
        _switchToChain(LASNA);
        _react(FeeMode.Metered);
        (address owner,,, bool active,,,,,,,,,,,,,,) = watcher.rules(ruleId);
        assertEq(owner, user);
        assertTrue(active);
        assertEq(watcher.budgetMirror(user), 0.01 ether);

        // A real swap pushes the price below the range.
        _switchToChain(BASE_SEPOLIA);
        mover.moveTo(key, -900);
        (, int24 tick,,) = PM.getSlot0(key.toId());
        assertLt(tick, -600);

        uint256 budgetBefore = executor.budget(user);
        uint256 floatBefore = executor.float();
        _switchToChain(LASNA);
        CallbackResult[] memory results = _react(FeeMode.Metered);
        assertEq(results.length, 1, "one callback");
        assertTrue(results[0].success, "callback delivered");
        assertEq(results[0].sender, address(watcher), "rvmId injected as the Watcher");

        (,,,,,,,,,, uint256 newTokenId) = executor.rules(ruleId);
        assertTrue(newTokenId != tokenId, "rule follows the new position");
        assertEq(I721(address(POSM)).ownerOf(newTokenId), user, "new position in the user's wallet");
        vm.expectRevert();
        I721(address(POSM)).ownerOf(tokenId); // the old one is burned
        assertEq(t0.balanceOf(address(executor)) + t1.balanceOf(address(executor)), 0, "executor holds nothing");

        uint256 charged = budgetBefore - executor.budget(user);
        assertGt(charged, 0, "the user paid for their callback");
        assertEq(executor.float(), floatBefore, "the float didn't pay");
        assertEq(IProxyDebt(proxy).debt(address(executor)), 0, "no debt at the proxy");
        console2.log("charged for the callback (wei)", charged);

        // The ack clears in-flight on the Watcher, and the re-range must not trigger itself again: the swap-free
        // range sits within one tick spacing of the price, inside the rule's buffer. (Live on 2026-12-02 the first
        // version re-fired four times into the same range; this is the regression test.)
        CallbackResult[] memory again = _react(FeeMode.Metered);
        assertEq(again.length, 0, "no second callback after the re-range");
        assertEq(watcher.inFlightRules().length, 0, "ack cleared in-flight");
        CallbackResult[] memory later = _react(FeeMode.Metered);
        assertEq(later.length, 0, "still quiet");
        (,,,,,,,, uint16 doneToday,, uint256 stillToken) = executor.rules(ruleId);
        assertEq(doneToday, 1, "exactly one action today");
        assertEq(stillToken, newTokenId, "the position wasn't re-ranged again");
    }

    // ------------------------------------------------------------ focused skips (direct calls as the proxy)

    function test_staleVersionSkipsAndCharges() public {
        vm.prank(user);
        executor.setRuleActive(ruleId, true); // version 2
        _moveBelow();
        uint256 before = executor.budget(user);
        vm.expectEmit(true, true, false, true, address(executor));
        emit Executor.Ack(7, ruleId, 1, 2, tokenId, 0, 0); // skipped · rule changed
        assertTrue(_deliver(address(watcher), 7, 1, -900, 1e12), "paid within the cap");
        assertEq(executor.budget(user), before - 1e12, "the skip was charged to the user");
    }

    function test_sameRangeSkips() public {
        _moveBelow();
        _execute(address(watcher), 20, 1, -900); // first re-range (done)
        (,,,,,,,,,, uint256 current) = executor.rules(ruleId);
        vm.prank(proxy);
        vm.expectEmit(true, true, false, false, address(executor));
        emit Executor.Ack(21, ruleId, 1, 0, current, 0, 0);
        executor.execute(address(watcher), 21, ruleId, 1, current, -900); // skipped: price within the buffer
    }

    function test_dailyCapStopsRunaways() public {
        for (uint64 i; i < 6; ++i) {
            (,,,,,,,,,, uint256 current) = executor.rules(ruleId);
            int24 target = i % 2 == 0 ? int24(-900) - int24(int64(i)) * 600 : int24(900) + int24(int64(i)) * 600;
            _switchToChain(BASE_SEPOLIA);
            mover.moveTo(key, target);
            (, int24 t,,) = PM.getSlot0(key.toId());
            vm.prank(proxy);
            executor.execute(address(watcher), 100 + i, ruleId, 1, current, t);
        }
        (,,,,,,,, uint16 done,,) = executor.rules(ruleId);
        assertLe(done, 6, "at most the daily cap");
    }

    function test_driftSkips() public {
        _moveBelow();
        vm.expectEmit(true, true, false, true, address(executor));
        emit Executor.Ack(8, ruleId, 1, 8, tokenId, 0, 0); // skipped · drift
        _execute(address(watcher), 8, 1, -2_000);
    }

    function test_priceReturnedSkips() public {
        vm.expectEmit(true, true, false, true, address(executor));
        emit Executor.Ack(9, ruleId, 1, 9, tokenId, 0, 0); // skipped · price came back
        _execute(address(watcher), 9, 1, 0);
    }

    function test_duplicateRequestIgnored() public {
        _moveBelow();
        _execute(address(watcher), 10, 1, -900);
        vm.expectEmit(true, true, false, true, address(executor));
        emit Executor.Ack(10, ruleId, 1, 12, tokenId, 0, 0); // duplicate
        _execute(address(watcher), 10, 1, -900);
    }

    function test_unknownSenderRejectedAndFloatPays() public {
        vm.deal(address(executor), address(executor).balance + 1 ether);
        _execute(makeAddr("someone-else"), 11, 1, -900);
        uint256 budgetBefore = executor.budget(user);
        vm.prank(proxy);
        executor.pay(1e12);
        assertEq(executor.budget(user), budgetBefore, "not charged to a user");
    }

    function test_emptyBudgetSkipsAndRecordsOwed() public {
        vm.prank(user);
        executor.withdraw(0.01 ether);
        vm.deal(address(executor), 1 ether); // the float
        _moveBelow();
        vm.expectEmit(true, true, false, true, address(executor));
        emit Executor.Ack(12, ruleId, 1, 5, tokenId, 0, 0); // skipped · budget empty
        assertTrue(_deliver(address(watcher), 12, 1, -900, 1e12), "paid within the cap");
        assertEq(executor.owed(user), 1e12, "the float paid and it's owed");
    }

    function test_payFitsTheProxyCapAfterAFullReRange() public {
        _moveBelow();
        uint256 before = executor.budget(user);
        assertTrue(_deliver(address(watcher), 13, 1, -900, 1e12), "pay() succeeded within 50,000 gas");
        assertEq(executor.budget(user), before - 1e12, "charged to the user");
    }

    function test_executeGas() public {
        _moveBelow();
        vm.prank(proxy);
        uint256 g = gasleft();
        executor.execute(address(watcher), 14, ruleId, 1, tokenId, -900);
        console2.log("execute() gas, a full re-range", g - gasleft());
    }

    // ------------------------------------------------------------ helpers

    function _moveBelow() internal {
        _switchToChain(BASE_SEPOLIA);
        mover.moveTo(key, -900);
    }

    function _execute(address rvmId, uint64 requestId, uint32 version, int24 triggerTick) internal {
        vm.prank(proxy);
        executor.execute(rvmId, requestId, ruleId, version, tokenId, triggerTick);
    }

    /// @dev Replace the harness proxy with ProxyLike so execute and pay share one transaction.
    function _deliver(address rvmId, uint64 requestId, uint32 version, int24 triggerTick, uint256 fee)
        internal
        returns (bool paid)
    {
        if (address(proxy).code.length != address(new ProxyLike()).code.length) {
            vm.etch(proxy, address(new ProxyLike()).code);
        }
        ProxyLike(payable(proxy)).deliver(
            address(executor),
            abi.encodeCall(Executor.execute, (rvmId, requestId, ruleId, version, tokenId, triggerTick)),
            fee
        );
        return ProxyLike(payable(proxy)).paid();
    }

    function _mint(address to, int24 lo, int24 hi, uint256 amount) internal returns (uint256 id) {
        t0.mint(to, amount);
        t1.mint(to, amount);
        vm.startPrank(to);
        t0.approve(address(PERMIT2), type(uint256).max);
        t1.approve(address(PERMIT2), type(uint256).max);
        PERMIT2.approve(address(t0), address(POSM), type(uint160).max, type(uint48).max);
        PERMIT2.approve(address(t1), address(POSM), type(uint160).max, type(uint48).max);
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            TickMath.getSqrtPriceAtTick(0),
            TickMath.getSqrtPriceAtTick(lo),
            TickMath.getSqrtPriceAtTick(hi),
            amount * 999 / 1000,
            amount * 999 / 1000
        );
        bytes[] memory p = new bytes[](2);
        p[0] = abi.encode(key, lo, hi, uint256(liq), type(uint128).max, type(uint128).max, to, bytes(""));
        p[1] = abi.encode(key.currency0, key.currency1);
        id = POSM.nextTokenId();
        POSM.modifyLiquidities(
            abi.encode(abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR)), p),
            block.timestamp + 60
        );
        vm.stopPrank();
    }
}
