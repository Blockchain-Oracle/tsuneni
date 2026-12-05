// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {HedgeExecutor} from "../src/hyper/HedgeExecutor.sol";
import {HyperAccountFactory} from "../src/hyper/HyperAccountFactory.sol";

/// @notice Deploys the Hyperliquid hedge on HyperEVM (999): the account factory and the HedgeExecutor (forge deploys
///         and links HedgeMath). Each fits a small block (3M gas), so no big-block toggle is needed. Then, on
///         Reactive mainnet: `Watcher.addChain(999, hedgeExecutor, poolManager)` and `setMinBudget(999, wei)`.
/// Env: PRIVATE_KEY, BOOK (default ../packages/shared/addresses/mainnet.json), HEDGE_FLOAT (wei of HYPE kept as the
///      house float for callbacks no user can be charged for; default 0).
contract DeployHedge is Script {
    function run() external {
        string memory BOOK = vm.envOr("BOOK", string("../packages/shared/addresses/mainnet.json"));
        string memory book = vm.readFile(BOOK);
        address proxy = vm.parseJsonAddress(book, ".hyperevm.callbackProxy");
        address watcher = vm.parseJsonAddress(book, ".reactive.watcher");
        require(block.chainid == 999, "HyperEVM only");

        vm.startBroadcast(vm.envUint("PRIVATE_KEY"));
        HyperAccountFactory factory = new HyperAccountFactory();
        HedgeExecutor hedge = new HedgeExecutor{value: vm.envOr("HEDGE_FLOAT", uint256(0))}(proxy, watcher, factory);
        vm.stopBroadcast();

        vm.writeJson(vm.toString(address(hedge)), BOOK, ".hyperevm.hedgeExecutor");
        vm.writeJson(vm.toString(address(factory)), BOOK, ".hyperevm.accountFactory");
        vm.writeJson(vm.toString(block.number), BOOK, ".hyperevm.startBlock");
        console2.log("HedgeExecutor", address(hedge));
        console2.log("HyperAccountFactory", address(factory));
    }
}
