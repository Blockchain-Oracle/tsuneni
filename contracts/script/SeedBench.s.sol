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

interface IERC20B {
    function approve(address, uint256) external returns (bool);
}

interface IWETHB {
    function deposit() external payable;
}

interface IERC721B {
    function isApprovedForAll(address, address) external view returns (bool);
    function setApprovalForAll(address, bool) external;
}

/// @notice The evidence pack's bench (Testnet, per action chain): a pool of its own (a fee tier nobody else uses,
///         opened at the demo pool's price, with one wide thin position), so the measured loops' price moves set off
///         only the rule each loop saves. Also the demo wallet's approvals the loops need (positions to the Executor,
///         USDC and WETH to Permit2, and Permit2 to the Executor and the PositionManager), and the PriceMover on the
///         pool. Writes `.<chain>.bench` in the address book, with the seeded position's `lower`/`upper`.
/// Env: PRIVATE_KEY (the demo wallet), CHAIN_KEY, WRAP (wei of ETH to wrap), SEED_USDC, SEED_WETH.
contract SeedBench is Script {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    address constant WETH = 0x4200000000000000000000000000000000000006;
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    string constant BOOK = "../packages/shared/addresses/testnet.json";
    uint24 constant FEE = 1200;
    int24 constant SPACING = 24;

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address me = vm.addr(pk);
        string memory book = vm.readFile(BOOK);
        string memory k = string.concat(".", vm.envString("CHAIN_KEY"));
        Executor executor = Executor(payable(vm.parseJsonAddress(book, string.concat(k, ".executor"))));
        PriceMover mover = PriceMover(payable(vm.parseJsonAddress(book, string.concat(k, ".priceMover"))));
        address usdc = vm.parseJsonAddress(book, string.concat(k, ".usdc"));
        IPositionManager posm = executor.posm();
        IPoolManager pm = executor.poolManager();
        (uint160 sqrtP,,,) = pm.getSlot0(PoolId.wrap(vm.parseJsonBytes32(book, string.concat(k, ".testPool.poolId"))));
        require(sqrtP != 0, "demo pool not initialised");
        PoolKey memory bench = PoolKey(Currency.wrap(usdc), Currency.wrap(WETH), FEE, SPACING, IHooks(address(0)));

        vm.startBroadcast(pk);
        if (vm.envOr("WRAP", uint256(0)) != 0) IWETHB(WETH).deposit{value: vm.envUint("WRAP")}();
        IERC20B(usdc).approve(PERMIT2, type(uint256).max);
        IERC20B(WETH).approve(PERMIT2, type(uint256).max);
        IAllowanceTransfer(PERMIT2).approve(usdc, address(posm), type(uint160).max, type(uint48).max);
        IAllowanceTransfer(PERMIT2).approve(WETH, address(posm), type(uint160).max, type(uint48).max);
        IAllowanceTransfer(PERMIT2).approve(usdc, address(executor), type(uint160).max, type(uint48).max);
        IAllowanceTransfer(PERMIT2).approve(WETH, address(executor), type(uint160).max, type(uint48).max);
        if (!IERC721B(address(posm)).isApprovedForAll(me, address(executor))) IERC721B(address(posm)).setApprovalForAll(address(executor), true);
        (uint160 have,,,) = pm.getSlot0(bench.toId());
        if (have == 0) pm.initialize(bench, sqrtP);
        (uint160 now_, int24 tick,,) = pm.getSlot0(bench.toId());
        int24 lo = ((tick - 1_200) / SPACING) * SPACING;
        int24 hi = ((tick + 1_200) / SPACING) * SPACING;
        uint256 a0 = vm.envUint("SEED_USDC");
        uint256 a1 = vm.envUint("SEED_WETH");
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(now_, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), a0, a1);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(bench, lo, hi, uint256(liq), uint128(a0 * 11 / 10), uint128(a1 * 11 / 10), me, bytes(""));
        params[1] = abi.encode(bench.currency0, bench.currency1);
        posm.modifyLiquidities(abi.encode(abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR)), params), block.timestamp + 300);
        mover.allow(bench, true);
        vm.stopBroadcast();

        vm.writeJson(
            string.concat(
                '{"poolId":"', vm.toString(PoolId.unwrap(bench.toId())),
                '","currency0":"', vm.toString(usdc),
                '","currency1":"', vm.toString(WETH),
                '","fee":', vm.toString(uint256(FEE)),
                ',"tickSpacing":', vm.toString(int256(SPACING)),
                ',"hooks":"0x0000000000000000000000000000000000000000"',
                // the seeded position's range: loops.ts keeps the bench's price inside it
                ',"lower":', vm.toString(int256(lo)),
                ',"upper":', vm.toString(int256(hi)), "}"
            ),
            BOOK,
            string.concat(k, ".bench")
        );
        console2.logBytes32(PoolId.unwrap(bench.toId()));
    }
}
