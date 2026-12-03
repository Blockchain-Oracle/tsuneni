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
import {Executor} from "../src/Executor.sol";
import {PriceMover} from "../src/testnet/PriceMover.sol";
import {RuleInput, Permits} from "../src/Types.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";

interface IWETHL {
    function deposit() external payable;
}

interface IERC721L {
    function isApprovedForAll(address, address) external view returns (bool);
    function setApprovalForAll(address, bool) external;
}

/// @notice The landing's one-tap live loop (Testnet, Base Sepolia): a pool of its own (a fee tier nobody else uses,
///         opened at the demo pool's price, with no other liquidity, so a move lands exactly where it's sent), one
///         narrow position in the demo wallet, a Keep-in-range rule on it that re-ranges without a swap and re-arms
///         itself (the re-range carries the rule to the new position), and the PriceMover allowed on the pool.
///         Each press of the landing's button moves the price past the position's far edge: one swap, one Reactive
///         reaction, one callback. Writes `.baseSepolia.loop` in the address book.
/// Env: PRIVATE_KEY (the demo wallet), WRAP (wei of ETH to wrap), LOOP_USDC, LOOP_WETH, MAX_PER_DAY.
contract SeedLoop is Script {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    address constant WETH = 0x4200000000000000000000000000000000000006;
    string constant BOOK = "../packages/shared/addresses/testnet.json";
    uint24 constant FEE = 1500;
    int24 constant SPACING = 30;
    int24 constant HALF = 3; // the position spans ±3 spacings around the price (≈ ±0.9 %)

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address me = vm.addr(pk);
        string memory book = vm.readFile(BOOK);
        Executor executor = Executor(payable(vm.parseJsonAddress(book, ".baseSepolia.executor")));
        PriceMover mover = PriceMover(payable(vm.parseJsonAddress(book, ".baseSepolia.priceMover")));
        address usdc = vm.parseJsonAddress(book, ".baseSepolia.usdc");
        IPositionManager posm = executor.posm();
        IPoolManager pm = executor.poolManager();

        PoolKey memory demo = PoolKey(Currency.wrap(usdc), Currency.wrap(WETH), 3000, 40, IHooks(address(0)));
        (uint160 sqrtP,,,) = pm.getSlot0(demo.toId());
        require(sqrtP != 0, "demo pool not initialised");
        PoolKey memory loop = PoolKey(Currency.wrap(usdc), Currency.wrap(WETH), FEE, SPACING, IHooks(address(0)));

        vm.startBroadcast(pk);
        if (vm.envOr("WRAP", uint256(0)) != 0) IWETHL(WETH).deposit{value: vm.envUint("WRAP")}();
        (uint160 have,,,) = pm.getSlot0(loop.toId());
        if (have == 0) pm.initialize(loop, sqrtP);
        (uint160 now_, int24 tick,,) = pm.getSlot0(loop.toId());
        int24 mid = (tick / SPACING) * SPACING;
        int24 lo = mid - HALF * SPACING;
        int24 hi = mid + HALF * SPACING;
        uint256 a0 = vm.envUint("LOOP_USDC");
        uint256 a1 = vm.envUint("LOOP_WETH");
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            now_, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), a0, a1
        );
        // the demo wallet's Permit2 allowances to the PositionManager were set by SeedTry; set them again if they lapsed
        IAllowanceTransfer(0x000000000022D473030F116dDEE9F6B43aC78BA3).approve(usdc, address(posm), type(uint160).max, type(uint48).max);
        IAllowanceTransfer(0x000000000022D473030F116dDEE9F6B43aC78BA3).approve(WETH, address(posm), type(uint160).max, type(uint48).max);
        uint256 tokenId = posm.nextTokenId();
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(loop, lo, hi, uint256(liq), uint128(a0 * 11 / 10), uint128(a1 * 11 / 10), me, bytes(""));
        params[1] = abi.encode(loop.currency0, loop.currency1);
        posm.modifyLiquidities(
            abi.encode(abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR)), params), block.timestamp + 300
        );
        if (!IERC721L(address(posm)).isApprovedForAll(me, address(executor))) IERC721L(address(posm)).setApprovalForAll(address(executor), true);

        RuleInput[] memory rules = new RuleInput[](1);
        RuleInput memory r;
        r.trigger = 1; // out of range
        r.action = 1; // re-range
        r.options = 0; // without a swap: the move alone sets the price
        r.slippageBps = 300;
        r.maxPerDay = uint16(vm.envOr("MAX_PER_DAY", uint256(24)));
        r.maxDrift = 600;
        r.tokenId = tokenId;
        rules[0] = r;
        Permits memory none;
        uint256[] memory ids = executor.createRules(rules, none);

        mover.allow(loop, true);
        vm.stopBroadcast();

        string memory json = string.concat(
            '{"poolId":"', vm.toString(PoolId.unwrap(loop.toId())),
            '","currency0":"', vm.toString(usdc),
            '","currency1":"', vm.toString(WETH),
            '","fee":', vm.toString(uint256(FEE)),
            ',"tickSpacing":', vm.toString(int256(SPACING)),
            ',"hooks":"0x0000000000000000000000000000000000000000","ruleId":', vm.toString(ids[0]),
            ',"tokenId":', vm.toString(tokenId), ',"home":', vm.toString(int256(mid)), "}"
        );
        vm.writeJson(json, BOOK, ".baseSepolia.loop");
        console2.log("loop rule", ids[0], "position", tokenId);
        console2.logBytes32(PoolId.unwrap(loop.toId()));
    }
}
