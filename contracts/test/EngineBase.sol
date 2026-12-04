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
    function transferFrom(address, address, uint256) external;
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

/// @notice The shared fork, contracts and helpers: every rule type and every copy runs through the real loop on a
///         Base Sepolia fork (a Uniswap v4 swap → the Watcher or Copier reacts through Reactive's real system
///         contract, metered → the callback proxy delivers → the action runs in the user's wallet → `pay()` charges).
abstract contract EngineBase is ReactiveTest {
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

    function setUp() public virtual {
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
