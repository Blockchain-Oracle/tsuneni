// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {Executor} from "../src/Executor.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {PriceMover} from "../src/testnet/PriceMover.sol";

/// @notice Deploys the Executor (its RuleBook and ActionBook libraries are deployed and linked by forge) and a
///         PriceMover on an action chain, and records them in the address book. The Watcher is set afterwards.
/// Env: PRIVATE_KEY, CHAIN_KEY (baseSepolia | unichainSepolia; base | unichain on Mainnet), POSITION_MANAGER,
///      CALLBACK_PROXY, WETH, SPOKE_POOL, V3_NPM, PRICE_MOVER (optional: reuse one), BOOK (optional: the address book,
///      Testnet's by default; ../packages/shared/addresses/mainnet.json on Mainnet), NO_PRICE_MOVER (Mainnet: none).
contract DeployAction is Script {
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    string constant TESTNET_BOOK = "../packages/shared/addresses/testnet.json";

    function run() external {
        string memory BOOK = vm.envOr("BOOK", TESTNET_BOOK);
        // "Move the price" is a Testnet tool: Mainnet prices move on their own
        bool noMover = vm.envOr("NO_PRICE_MOVER", false);
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);
        IPositionManager posm = IPositionManager(vm.envAddress("POSITION_MANAGER"));
        address proxy = vm.envAddress("CALLBACK_PROXY");
        string memory chainKey = vm.envString("CHAIN_KEY");

        vm.startBroadcast(pk);
        Executor executor = new Executor(
            posm, IAllowanceTransfer(PERMIT2), vm.envAddress("WETH"), proxy, address(0), deployer, vm.envAddress("SPOKE_POOL"), vm.envAddress("V3_NPM")
        );
        address existing = vm.envOr("PRICE_MOVER", address(0));
        PriceMover mover = noMover
            ? PriceMover(payable(address(0)))
            : existing != address(0) ? PriceMover(payable(existing)) : new PriceMover(posm.poolManager(), IPayable(payable(proxy)));
        vm.stopBroadcast();

        string memory k = string.concat(".", chainKey);
        // BOOK_EXECUTOR_KEY: "baselineExecutor" for the polling-bot baseline's own instance
        vm.writeJson(vm.toString(address(executor)), BOOK, string.concat(k, ".", vm.envOr("BOOK_EXECUTOR_KEY", string("executor"))));
        if (keccak256(bytes(vm.envOr("BOOK_EXECUTOR_KEY", string("executor")))) != keccak256("executor")) return;
        if (!noMover) vm.writeJson(vm.toString(address(mover)), BOOK, string.concat(k, ".priceMover"));
        vm.writeJson(vm.toString(address(posm)), BOOK, string.concat(k, ".positionManager"));
        vm.writeJson(vm.toString(address(posm.poolManager())), BOOK, string.concat(k, ".poolManager"));
        vm.writeJson(vm.toString(proxy), BOOK, string.concat(k, ".callbackProxy"));
        vm.writeJson(vm.toString(block.chainid), BOOK, string.concat(k, ".chainId"));
        vm.writeJson(vm.toString(vm.envAddress("SPOKE_POOL")), BOOK, string.concat(k, ".spokePool"));
        vm.writeJson(vm.toString(vm.envAddress("V3_NPM")), BOOK, string.concat(k, ".v3PositionManager"));
        console2.log("Executor", address(executor));
        console2.log("PriceMover", address(mover));
    }
}
