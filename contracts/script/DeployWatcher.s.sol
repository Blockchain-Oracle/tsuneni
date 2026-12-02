// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {Watcher} from "../src/Watcher.sol";

/// @notice Deploys the Watcher on Lasna, pointed at one action chain's Executor, and funds it with lREACT.
/// Env: PRIVATE_KEY, ACTION_CHAIN_ID, EXECUTOR, POOL_MANAGER, WATCHER_FUNDING (wei), CALLBACK_GAS, CHAIN_KEY.
contract DeployWatcher is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        vm.startBroadcast(pk);
        Watcher watcher = new Watcher{value: vm.envUint("WATCHER_FUNDING")}(
            vm.envUint("ACTION_CHAIN_ID"),
            vm.envAddress("EXECUTOR"),
            vm.envAddress("POOL_MANAGER"),
            uint64(vm.envUint("CALLBACK_GAS")),
            60 // ack timeout in Lasna blocks (≈ 66 s)
        );
        vm.stopBroadcast();
        // Each action chain's object records the Watcher (on Lasna) that serves it.
        string memory path = "../packages/shared/addresses/testnet.json";
        vm.writeJson(string.concat('"', vm.toString(address(watcher)), '"'), path, string.concat(".", vm.envString("CHAIN_KEY"), ".watcher"));
        vm.writeJson(vm.toString(block.chainid), path, ".lasna.chainId");
        console2.log("Watcher", address(watcher));
    }
}
