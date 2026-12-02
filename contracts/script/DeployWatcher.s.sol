// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {Watcher} from "../src/Watcher.sol";

/// @notice Deploys the one Watcher for the mode on Lasna, serving both action chains' Executors from the address
///         book, and funds it with lREACT. Each Executor is then pointed at it (`setWatcher`).
/// Env: PRIVATE_KEY, WATCHER_FUNDING (wei), GUARD_POOLS (Mainnet: true).
contract DeployWatcher is Script {
    string constant BOOK = "../packages/shared/addresses/testnet.json";

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        string memory book = vm.readFile(BOOK);
        uint256[] memory ids = new uint256[](2);
        address[] memory executors = new address[](2);
        address[] memory pms = new address[](2);
        ids[0] = vm.parseJsonUint(book, ".baseSepolia.chainId");
        executors[0] = vm.parseJsonAddress(book, ".baseSepolia.executor");
        pms[0] = vm.parseJsonAddress(book, ".baseSepolia.poolManager");
        ids[1] = vm.parseJsonUint(book, ".unichainSepolia.chainId");
        executors[1] = vm.parseJsonAddress(book, ".unichainSepolia.executor");
        pms[1] = vm.parseJsonAddress(book, ".unichainSepolia.poolManager");

        vm.startBroadcast(pk);
        Watcher watcher = new Watcher{value: vm.envUint("WATCHER_FUNDING")}(ids, executors, pms, vm.envOr("GUARD_POOLS", false));
        vm.stopBroadcast();

        vm.writeJson(vm.toString(address(watcher)), BOOK, ".lasna.watcher");
        vm.writeJson(vm.toString(block.chainid), BOOK, ".lasna.chainId");
        console2.log("Watcher", address(watcher));
    }
}
