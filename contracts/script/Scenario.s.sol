// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {Actions} from "@uniswap/v4-periphery/src/libraries/Actions.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {Executor} from "../src/Executor.sol";
import {Kinds, RuleInput, Permits, MoveInput, OpenInput} from "../src/Types.sol";

interface IERC20S {
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
    function balanceOf(address) external view returns (uint256);
}

interface IWETHS {
    function deposit() external payable;
}

interface IV3NpmS {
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

    function mint(MintParams calldata) external payable returns (uint256, uint128, uint256, uint256);
    function approve(address, uint256) external;
}

interface IV3PoolS {
    function slot0() external view returns (uint160, int24, uint16, uint16, uint16, uint8, bool);
}

interface I721S {
    function setApprovalForAll(address, bool) external;
}

/// @notice The S02 live loops on Testnet, one scenario at a time: each mints a small fresh position around the
///         live price in our USDC/WETH test pool and saves its rule, so one scenario's price moves can't set off
///         another's. The price is then moved with the PriceMover (`cast send`), which is the loop's origin tx.
/// Env: PRIVATE_KEY, CHAIN_KEY (baseSepolia | unichainSepolia), USDC.
contract Scenario is Script {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant WETH = 0x4200000000000000000000000000000000000006;
    string constant BOOK = "../packages/shared/addresses/testnet.json";
    int24 constant SPACING = 40;
    uint256 constant BUDGET = 0; // the budget is topped up once in `prepare` (it's per user, shared by their rules)

    uint256 pk;
    address me;
    Executor executor;
    IPositionManager posm;
    IPoolManager pm;
    PoolKey key;

    function _load() internal {
        pk = vm.envUint("PRIVATE_KEY");
        me = vm.addr(pk);
        string memory book = vm.readFile(BOOK);
        string memory k = string.concat(".", vm.envString("CHAIN_KEY"));
        executor = Executor(payable(vm.parseJsonAddress(book, string.concat(k, ".executor"))));
        posm = executor.posm();
        pm = executor.poolManager();
        key = PoolKey(Currency.wrap(vm.envAddress("USDC")), Currency.wrap(WETH), 3000, SPACING, IHooks(address(0)));
    }

    /// @notice One-time: approvals for the new Executor (positions and Permit2 for orders), WETH, the mover's reserve.
    function prepare(uint256 wrapWei, uint256 moverUsdc, uint256 moverWeth, uint256 budget, uint256 float_) external {
        _load();
        string memory book = vm.readFile(BOOK);
        address mover = vm.parseJsonAddress(book, string.concat(".", vm.envString("CHAIN_KEY"), ".priceMover"));
        address usdc = Currency.unwrap(key.currency0);
        vm.startBroadcast(pk);
        if (wrapWei != 0) IWETHS(WETH).deposit{value: wrapWei}();
        I721S(address(posm)).setApprovalForAll(address(executor), true);
        IERC20S(usdc).approve(PERMIT2, type(uint256).max);
        IERC20S(WETH).approve(PERMIT2, type(uint256).max);
        IAllowanceTransfer(PERMIT2).approve(usdc, address(posm), type(uint160).max, type(uint48).max);
        IAllowanceTransfer(PERMIT2).approve(WETH, address(posm), type(uint160).max, type(uint48).max);
        IAllowanceTransfer(PERMIT2).approve(usdc, address(executor), 5_000_000, uint48(block.timestamp + 30 days));
        IAllowanceTransfer(PERMIT2).approve(WETH, address(executor), 0.001 ether, uint48(block.timestamp + 30 days));
        if (moverUsdc != 0) IERC20S(usdc).transfer(mover, moverUsdc);
        if (moverWeth != 0) IERC20S(WETH).transfer(mover, moverWeth);
        if (budget != 0) executor.topUp{value: budget}();
        if (float_ != 0) {
            (bool ok,) = address(executor).call{value: float_}("");
            require(ok, "float");
        }
        vm.stopBroadcast();
    }

    /// @notice Exit when the price falls `below` ticks under now, paid out as USDC (currency0).
    function exitBelow(int24 below) external {
        _load();
        int24 t = _tick();
        RuleInput memory x = _rule(Kinds.BELOW, Kinds.EXIT);
        x.below = t - below;
        x.payout = Kinds.PAY_TOKEN0;
        _open(x);
    }

    /// @notice Exit at whichever comes first: `down` under or `up` over now.
    function either(int24 down, int24 up) external {
        _load();
        int24 t = _tick();
        RuleInput memory x = _rule(Kinds.EITHER, Kinds.EXIT);
        (x.below, x.above) = (t - down, t + up);
        _open(x);
    }

    /// @notice A trailing exit: sells when the price falls `trail` ticks from its best since now.
    function trailing(int24 trail) external {
        _load();
        RuleInput memory x = _rule(Kinds.TRAILING, Kinds.EXIT);
        x.trail = trail;
        _open(x);
    }

    /// @notice Collect fees every `interval` seconds.
    function collect(uint32 interval) external {
        _load();
        RuleInput memory x = _rule(Kinds.SCHEDULE, Kinds.COLLECT);
        x.interval = interval;
        _open(x);
    }

    /// @notice A token order: sell `amount` USDC for WETH when the price falls `below` ticks under now.
    function order(int24 below, uint128 amount) external {
        _load();
        RuleInput memory x = _rule(Kinds.BELOW, Kinds.SWAP);
        (x.below, x.orderPool, x.tokenIn, x.limit) = (_tick() - below, key, Currency.unwrap(key.currency0), amount);
        _save(x);
    }

    /// @notice Exit this pool's position when a second pool of ours (0.20%, spacing 20) rises `up` ticks. (The
    ///         common tiers on Base Sepolia were opened by others at extreme prices.)
    function priceTrigger(int24 up) external {
        _load();
        PoolKey memory other = PoolKey(key.currency0, key.currency1, 2000, 20, IHooks(address(0)));
        (uint160 sp, int24 t,,) = pm.getSlot0(other.toId());
        if (sp == 0) {
            (uint160 sqrtP, int24 here,,) = pm.getSlot0(key.toId());
            vm.broadcast(pk);
            pm.initialize(other, sqrtP);
            t = here;
            _mint(other, (t / 20) * 20 - 2_000, (t / 20) * 20 + 2_000, 300_000, 0.00002 ether);
        }
        RuleInput memory x = _rule(Kinds.ABOVE, Kinds.EXIT);
        (x.above, x.triggerPool) = (t + up, PoolId.unwrap(other.toId()));
        _open(x);
        console2.log("trigger pool");
        console2.logBytes32(PoolId.unwrap(other.toId()));
    }

    /// @notice Two steps: exit when the price rises `up`, then buy WETH back with `amount` USDC when it's back
    ///         `down` under where it started.
    function chained(int24 up, int24 down, uint128 amount) external {
        _load();
        int24 t = _tick();
        RuleInput[] memory xs = new RuleInput[](2);
        xs[0] = _rule(Kinds.ABOVE, Kinds.EXIT);
        (xs[0].above, xs[0].nextIndex) = (t + up, 2);
        xs[1] = _rule(Kinds.BELOW, Kinds.SWAP);
        (xs[1].below, xs[1].orderPool, xs[1].tokenIn, xs[1].limit, xs[1].tokenId) =
            (t - down, key, Currency.unwrap(key.currency0), amount, 0);
        xs[0].tokenId = _mintAround(t);
        _create(xs);
    }

    /// @notice On Unichain: exit this chain's position when the Base Sepolia test pool falls `below` ticks
    ///         under `baseTick` (read from Base just before).
    function crossChain(uint256 baseChainId, bytes32 basePool, int24 baseTick, int24 below) external {
        _load();
        RuleInput memory x = _rule(Kinds.BELOW, Kinds.EXIT);
        (x.below, x.triggerChainId, x.triggerPool) = (baseTick - below, baseChainId, basePool);
        _open(x);
    }

    /// @notice A keep-in-range rule whose position sits just inside the price, for the edit-mid-flight check.
    function keepInRange() external {
        _load();
        _open(_rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE));
    }

    // ---------------------------------------------------------------- S03

    /// @notice Move this pool's position into our 0.20% pool (spacing 20) when the price rises `up` ticks.
    function moveHere(int24 up) external {
        _load();
        PoolKey memory other = PoolKey(key.currency0, key.currency1, 2000, 20, IHooks(address(0)));
        RuleInput memory x = _rule(Kinds.ABOVE, Kinds.MOVE);
        (x.above, x.orderPool) = (_tick() + up, other);
        _open(x);
    }

    /// @notice On the destination chain: register a cross-chain Move arriving as `minAmount`+ WETH into our test
    ///         pool, with a Keep-in-range rule waiting for the new position.
    function registerArrival(bytes32 moveId, uint256 minAmount) external {
        _load();
        RuleInput[] memory xs = new RuleInput[](1);
        xs[0] = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        Permits memory p;
        vm.broadcast(pk);
        uint256[] memory ids = executor.registerMove(moveId, MoveInput(key, 800, 3_000, WETH, minAmount, 0, 0), xs, p);
        console2.log("waiting rule", ids[0]);
    }

    /// @notice On the origin chain: a position worth about `wethWorth` WETH that moves to `destKey` on
    ///         `destChainId` (bridged as WETH, fee cap 1%) when the price rises `up` ticks.
    function moveCross(int24 up, bytes32 moveId, uint256 destChainId, address destUsdc, uint256 usdcAmt, uint256 wethAmt)
        external
    {
        _load();
        int24 t = _tick();
        RuleInput memory x = _rule(Kinds.ABOVE, Kinds.MOVE);
        PoolKey memory dest = PoolKey(Currency.wrap(destUsdc), Currency.wrap(WETH), 3000, SPACING, IHooks(address(0)));
        (x.above, x.orderPool, x.destChainId, x.tokenIn, x.maxFeeBps, x.moveId) = (t + up, dest, destChainId, WETH, 100, moveId);
        int24 f = t / SPACING * SPACING;
        x.tokenId = _mint(key, f - 400, f + 400, usdcAmt, wethAmt);
        _save(x);
    }

    /// @notice Keep the wallet's USDC/WETH at `targetBps` USDC by value (drift `driftBps`), checked every 60 s,
    ///         selling at most `cap0` USDC or `cap1` WETH in all.
    function rebalance(uint16 targetBps, uint16 driftBps, uint128 cap0, uint128 cap1) external {
        _load();
        RuleInput memory x = _rule(Kinds.SCHEDULE, Kinds.REBALANCE);
        (x.orderPool, x.interval, x.targetBps, x.driftBps, x.amount, x.limit) = (key, 60, targetBps, driftBps, cap0, cap1);
        _save(x);
    }

    /// @notice Mint a small Uniswap v3 position in the live v3 USDC/WETH 0.30% pool, then move it into our v4 test
    ///         pool in one Executor transaction (with a Keep-in-range rule).
    function v3ToV4(address v3Npm, address v3Pool, uint256 usdcAmt, uint256 wethAmt) external {
        _load();
        (, int24 vt,,,,,) = IV3PoolS(v3Pool).slot0();
        int24 vf = vt / 60 * 60;
        address usdc = Currency.unwrap(key.currency0);
        vm.startBroadcast(pk);
        IERC20S(usdc).approve(v3Npm, type(uint256).max);
        IERC20S(WETH).approve(v3Npm, type(uint256).max);
        (uint256 v3Id,,,) = IV3NpmS(v3Npm).mint(
            IV3NpmS.MintParams(usdc, WETH, 3000, vf - 600, vf + 600, usdcAmt, wethAmt, 0, 0, me, block.timestamp + 300)
        );
        IV3NpmS(v3Npm).approve(address(executor), v3Id);
        int24 t = _tick();
        int24 f = t / SPACING * SPACING;
        RuleInput[] memory xs = new RuleInput[](1);
        xs[0] = _rule(Kinds.OUT_OF_RANGE, Kinds.RERANGE);
        Permits memory p;
        (uint256 newId, uint256[] memory ids) =
            executor.moveFromV3(v3Id, 0, 0, OpenInput(key, f - 1_200, f + 1_200, 0, 0, false, 300, t, 600), xs, p);
        vm.stopBroadcast();
        console2.log("v3 position", v3Id);
        console2.log("v4 position", newId);
        console2.log("rule", ids[0]);
    }

    // ---------------------------------------------------------------- helpers

    function _rule(uint8 trigger, uint8 action) internal pure returns (RuleInput memory x) {
        x.trigger = trigger;
        x.action = action;
        x.slippageBps = 300;
        x.maxDrift = 600;
    }

    function _open(RuleInput memory x) internal {
        x.tokenId = _mintAround(_tick());
        _save(x);
    }

    function _save(RuleInput memory x) internal {
        RuleInput[] memory xs = new RuleInput[](1);
        xs[0] = x;
        _create(xs);
    }

    function _create(RuleInput[] memory xs) internal {
        Permits memory p;
        vm.broadcast(pk);
        uint256[] memory ids = executor.createRules{value: BUDGET}(xs, p);
        for (uint256 i; i < ids.length; ++i) console2.log("rule", ids[i]);
    }

    function _tick() internal view returns (int24 t) {
        (, t,,) = pm.getSlot0(key.toId());
    }

    function _mintAround(int24 t) internal returns (uint256) {
        int24 f = t / SPACING * SPACING;
        if (t < 0 && t % SPACING != 0) f -= SPACING;
        // small on purpose (≈ $0.10): Testnet funds are scarce and the loop works the same at any size
        return _mint(key, f - 400, f + 400, vm.envOr("POS_USDC", uint256(50_000)), vm.envOr("POS_WETH", uint256(0.000017 ether)));
    }

    function _mint(PoolKey memory k, int24 lo, int24 hi, uint256 a0, uint256 a1) internal returns (uint256 id) {
        (uint160 sqrtP,,,) = pm.getSlot0(k.toId());
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            sqrtP, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), a0, a1
        );
        bytes[] memory p = new bytes[](2);
        p[0] = abi.encode(k, lo, hi, uint256(liq), uint128(a0 * 11 / 10), uint128(a1 * 11 / 10), me, bytes(""));
        p[1] = abi.encode(k.currency0, k.currency1);
        id = posm.nextTokenId();
        vm.broadcast(pk);
        posm.modifyLiquidities(
            abi.encode(abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR)), p),
            block.timestamp + 300
        );
        console2.log("position", id);
    }
}
