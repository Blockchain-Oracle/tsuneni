// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {Actions} from "@uniswap/v4-periphery/src/libraries/Actions.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {Executor} from "../src/Executor.sol";

interface IWETH {
    function deposit() external payable;
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
}

interface IERC20A {
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
}

interface I721 {
    function setApprovalForAll(address, bool) external;
}

/// @notice S01 on an action chain (Base Sepolia or Unichain Sepolia): our own USDC/WETH pool (0.30%, tick spacing 40, no hook), background liquidity,
///         one test position with a Keep-in-range rule, and a funded PriceMover. Small testnet amounts on purpose.
contract SeedS01 is Script {
    using PoolIdLibrary for PoolKey;

    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant WETH = 0x4200000000000000000000000000000000000006; // currency1
    int24 constant SPACING = 40;
    int24 constant START_TICK = 196_200; // ≈ 1 WETH = 3,012 USDC

    string constant BOOK = "../packages/shared/addresses/testnet.json";

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address me = vm.addr(pk);
        string memory chainKey = vm.envString("CHAIN_KEY");
        address USDC = vm.envAddress("USDC"); // Circle USDC on this chain (currency0: its address sorts below WETH)
        string memory book = vm.readFile(BOOK);
        Executor executor = Executor(payable(vm.parseJsonAddress(book, string.concat(".", chainKey, ".executor"))));
        address mover = vm.parseJsonAddress(book, string.concat(".", chainKey, ".priceMover"));
        address watcher = vm.parseJsonAddress(book, string.concat(".", chainKey, ".watcher"));
        IPositionManager posm = executor.posm();
        IPoolManager pm = executor.poolManager();
        PoolKey memory key = PoolKey(Currency.wrap(USDC), Currency.wrap(WETH), 3000, SPACING, IHooks(address(0)));

        vm.startBroadcast(pk);
        executor.setWatcher(watcher);
        IWETH(WETH).deposit{value: 0.0012 ether}();
        _approve(USDC, address(posm));
        _approve(WETH, address(posm));
        pm.initialize(key, TickMath.getSqrtPriceAtTick(START_TICK));
        _mint(posm, key, 192_200, 200_200, 1_800_000, 0.0006 ether, me); // background liquidity
        uint256 tokenId = _mint(posm, key, 195_800, 196_600, 900_000, 0.0003 ether, me); // the rule's position
        I721(address(posm)).setApprovalForAll(address(executor), true);
        Executor.RuleInput[] memory inputs = new Executor.RuleInput[](1);
        inputs[0] = Executor.RuleInput({kind: 1, tokenId: tokenId, maxDrift: 400, slippageBps: 300, buffer: 0, maxPerDay: 0});
        uint256 ruleId = executor.createRules{value: 0.0001 ether}(inputs, Executor.PermitForAll(0, 0, ""))[0];
        IERC20A(USDC).transfer(mover, 8_000_000);
        IWETH(WETH).transfer(mover, 0.0003 ether);
        vm.stopBroadcast();

        string memory obj = "pool";
        vm.serializeBytes32(obj, "poolId", PoolId.unwrap(key.toId()));
        vm.serializeAddress(obj, "currency0", USDC);
        vm.serializeAddress(obj, "currency1", WETH);
        vm.serializeUint(obj, "fee", 3000);
        vm.serializeInt(obj, "tickSpacing", SPACING);
        vm.serializeUint(obj, "s01TokenId", tokenId);
        string memory json = vm.serializeUint(obj, "s01RuleId", ruleId);
        vm.writeJson(json, BOOK, string.concat(".", chainKey, ".testPool"));
        console2.log("tokenId", tokenId);
        console2.log("ruleId", ruleId);
    }

    function _approve(address token, address posm) internal {
        IERC20A(token).approve(PERMIT2, type(uint256).max);
        IAllowanceTransfer(PERMIT2).approve(token, posm, type(uint160).max, type(uint48).max);
    }

    function _mint(IPositionManager posm, PoolKey memory key, int24 lo, int24 hi, uint256 amt0, uint256 amt1, address to)
        internal
        returns (uint256 id)
    {
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            TickMath.getSqrtPriceAtTick(START_TICK),
            TickMath.getSqrtPriceAtTick(lo),
            TickMath.getSqrtPriceAtTick(hi),
            amt0 * 99 / 100,
            amt1 * 99 / 100
        );
        bytes[] memory p = new bytes[](2);
        p[0] = abi.encode(key, lo, hi, uint256(liq), uint128(amt0), uint128(amt1), to, bytes(""));
        p[1] = abi.encode(key.currency0, key.currency1);
        id = posm.nextTokenId();
        posm.modifyLiquidities(
            abi.encode(abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR)), p),
            block.timestamp + 300
        );
    }
}
