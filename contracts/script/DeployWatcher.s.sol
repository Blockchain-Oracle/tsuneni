// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {Watcher} from "../src/Watcher.sol";

/// @notice Deploys the one Watcher for the mode on Lasna, serving both action chains' Executors from the address
///         book, and funds it with lREACT. Each Executor is then pointed at it (`setWatcher`).
/// Env: PRIVATE_KEY, WATCHER_FUNDING (wei), GUARD_POOLS (Mainnet: true).
contract DeployWatcher is Script {
    string constant TESTNET_BOOK = "../packages/shared/addresses/testnet.json";

    /// Env (Mainnet): BOOK=../packages/shared/addresses/mainnet.json, BASE_KEY=base, UNICHAIN_KEY=unichain,
    /// REACTIVE_KEY=reactive, GUARD_POOLS=true (only listed pools are watched). Testnet's keys by default.
    function run() external {
        string memory BOOK = vm.envOr("BOOK", TESTNET_BOOK);
        string memory b = string.concat(".", vm.envOr("BASE_KEY", string("baseSepolia")));
        string memory u = string.concat(".", vm.envOr("UNICHAIN_KEY", string("unichainSepolia")));
        string memory r = string.concat(".", vm.envOr("REACTIVE_KEY", string("lasna")));
        uint256 pk = vm.envUint("PRIVATE_KEY");
        string memory book = vm.readFile(BOOK);
        uint256[] memory ids = new uint256[](2);
        address[] memory executors = new address[](2);
        address[] memory pms = new address[](2);
        ids[0] = vm.parseJsonUint(book, string.concat(b, ".chainId"));
        executors[0] = vm.parseJsonAddress(book, string.concat(b, ".executor"));
        pms[0] = vm.parseJsonAddress(book, string.concat(b, ".poolManager"));
        ids[1] = vm.parseJsonUint(book, string.concat(u, ".chainId"));
        executors[1] = vm.parseJsonAddress(book, string.concat(u, ".executor"));
        pms[1] = vm.parseJsonAddress(book, string.concat(u, ".poolManager"));

        vm.startBroadcast(pk);
        Watcher watcher = new Watcher{value: vm.envUint("WATCHER_FUNDING")}(ids, executors, pms, vm.envOr("GUARD_POOLS", false));
        vm.stopBroadcast();

        vm.writeJson(vm.toString(address(watcher)), BOOK, string.concat(r, ".watcher"));
        vm.writeJson(vm.toString(block.chainid), BOOK, string.concat(r, ".chainId"));
        console2.log("Watcher", address(watcher));
    }
}
