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
import {PriceMover} from "../src/testnet/PriceMover.sol";
import {TestnetFunder} from "../src/testnet/TestnetFunder.sol";

interface IERC20T {
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
}

interface IWETHT {
    function deposit() external payable;
}

/// @notice Try on Testnet, per action chain, after DeployAction: the TestnetFunder (its operator is the funding
///         route's key), two Try pools apart from the demo pool (custom fee tiers, opened at the demo pool's price
///         and seeded with a wide position), the PriceMover's allowlist (demo + Try pools) and reserves, and the
///         address book's `testnetFunder` and `tryPools`.
/// Env: PRIVATE_KEY, CHAIN_KEY, USDC, TRY_OPERATOR, SEED_USDC, SEED_WETH (per pool), MOVER_USDC, MOVER_WETH,
///      FUNDER_ETH, FUNDER_WETH, FUNDER_USDC, WRAP (wei of ETH to wrap first).
contract SeedTry is Script {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant WETH = 0x4200000000000000000000000000000000000006;
    string constant BOOK = "../packages/shared/addresses/testnet.json";
    /// @dev (fee, spacing) for the two Try pools: tiers nobody else uses, so their price starts where ours does
    uint24 constant FEE_A = 2500;
    int24 constant SPACING_A = 50;
    uint24 constant FEE_B = 3500;
    int24 constant SPACING_B = 70;

    uint256 pk;
    address me;
    Executor executor;
    IPositionManager posm;
    IPoolManager pm;

    function run() external {
        pk = vm.envUint("PRIVATE_KEY");
        me = vm.addr(pk);
        string memory book = vm.readFile(BOOK);
        string memory k = string.concat(".", vm.envString("CHAIN_KEY"));
        executor = Executor(payable(vm.parseJsonAddress(book, string.concat(k, ".executor"))));
        posm = executor.posm();
        pm = executor.poolManager();
        PriceMover mover = PriceMover(payable(vm.parseJsonAddress(book, string.concat(k, ".priceMover"))));
        address usdc = vm.envAddress("USDC");
        PoolKey memory demo = PoolKey(Currency.wrap(usdc), Currency.wrap(WETH), 3000, 40, IHooks(address(0)));
        (uint160 sqrtP,,,) = pm.getSlot0(demo.toId());
        require(sqrtP != 0, "demo pool not initialised");

        vm.startBroadcast(pk);
        if (vm.envOr("WRAP", uint256(0)) != 0) IWETHT(WETH).deposit{value: vm.envUint("WRAP")}();
        IERC20T(usdc).approve(PERMIT2, type(uint256).max);
        IERC20T(WETH).approve(PERMIT2, type(uint256).max);
        IAllowanceTransfer(PERMIT2).approve(usdc, address(posm), type(uint160).max, type(uint48).max);
        IAllowanceTransfer(PERMIT2).approve(WETH, address(posm), type(uint160).max, type(uint48).max);

        TestnetFunder funder = new TestnetFunder(vm.envAddress("TRY_OPERATOR"), WETH, usdc, address(executor));
        vm.stopBroadcast();

        PoolKey memory a = PoolKey(Currency.wrap(usdc), Currency.wrap(WETH), FEE_A, SPACING_A, IHooks(address(0)));
        PoolKey memory b = PoolKey(Currency.wrap(usdc), Currency.wrap(WETH), FEE_B, SPACING_B, IHooks(address(0)));
        _open(a, sqrtP);
        _open(b, sqrtP);

        vm.startBroadcast(pk);
        mover.allow(demo, true);
        mover.allow(a, true);
        mover.allow(b, true);
        if (vm.envOr("MOVER_USDC", uint256(0)) != 0) IERC20T(usdc).transfer(address(mover), vm.envUint("MOVER_USDC"));
        if (vm.envOr("MOVER_WETH", uint256(0)) != 0) IERC20T(WETH).transfer(address(mover), vm.envUint("MOVER_WETH"));
        if (vm.envOr("FUNDER_WETH", uint256(0)) != 0) IERC20T(WETH).transfer(address(funder), vm.envUint("FUNDER_WETH"));
        if (vm.envOr("FUNDER_USDC", uint256(0)) != 0) IERC20T(usdc).transfer(address(funder), vm.envUint("FUNDER_USDC"));
        if (vm.envOr("FUNDER_ETH", uint256(0)) != 0) {
            (bool ok,) = address(funder).call{value: vm.envUint("FUNDER_ETH")}("");
            require(ok, "funder ETH");
        }
        vm.stopBroadcast();

        vm.writeJson(vm.toString(address(funder)), BOOK, string.concat(k, ".testnetFunder"));
        vm.writeJson(string.concat("[", _json(a), ",", _json(b), "]"), BOOK, string.concat(k, ".tryPools"));
        console2.log("TestnetFunder", address(funder));
        console2.logBytes32(PoolId.unwrap(a.toId()));
        console2.logBytes32(PoolId.unwrap(b.toId()));
    }

    /// @dev Open a Try pool at the demo pool's price (once) and seed it with a wide position (±~20%).
    function _open(PoolKey memory p, uint160 sqrtP) internal {
        (uint160 have, int24 tick,,) = pm.getSlot0(p.toId());
        if (have == 0) {
            vm.broadcast(pk);
            pm.initialize(p, sqrtP);
            tick = TickMath.getTickAtSqrtPrice(sqrtP);
        }
        int24 s = p.tickSpacing;
        int24 lo = ((tick - 2_000) / s) * s;
        int24 hi = ((tick + 2_000) / s) * s;
        (uint160 now_,,,) = pm.getSlot0(p.toId());
        uint256 a0 = vm.envUint("SEED_USDC");
        uint256 a1 = vm.envUint("SEED_WETH");
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(now_ == 0 ? sqrtP : now_, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), a0, a1);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(p, lo, hi, uint256(liq), uint128(a0 * 11 / 10), uint128(a1 * 11 / 10), me, bytes(""));
        params[1] = abi.encode(p.currency0, p.currency1);
        vm.broadcast(pk);
        posm.modifyLiquidities(abi.encode(abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR)), params), block.timestamp + 300);
    }

    function _json(PoolKey memory p) internal pure returns (string memory) {
        return string.concat(
            '{"poolId":"', vm.toString(PoolId.unwrap(p.toId())),
            '","currency0":"', vm.toString(Currency.unwrap(p.currency0)),
            '","currency1":"', vm.toString(Currency.unwrap(p.currency1)),
            '","fee":', vm.toString(uint256(p.fee)),
            ',"tickSpacing":', vm.toString(int256(p.tickSpacing)),
            ',"hooks":"', vm.toString(address(p.hooks)), '"}'
        );
    }
}
