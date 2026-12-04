// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {Copier} from "../src/Copier.sol";

/// @notice Deploys the Copier on the mode's reactive chain, watching leaders on both action chains for the
///         CopyExecutors in the address book, and funds it with lREACT (its own fuel, apart from the Watcher's).
///         Each CopyExecutor is then pointed at it (`setCopier`).
/// Env: PRIVATE_KEY, COPIER_FUNDING (wei). Mainnet: BOOK=../packages/shared/addresses/mainnet.json, BASE_KEY=base,
///      UNICHAIN_KEY=unichain, REACTIVE_KEY=reactive. Testnet's keys by default.
contract DeployCopier is Script {
    string constant TESTNET_BOOK = "../packages/shared/addresses/testnet.json";

    function run() external {
        string memory BOOK = vm.envOr("BOOK", TESTNET_BOOK);
        string memory book = vm.readFile(BOOK);
        string[2] memory keys = [
            string.concat(".", vm.envOr("BASE_KEY", string("baseSepolia"))),
            string.concat(".", vm.envOr("UNICHAIN_KEY", string("unichainSepolia")))
        ];
        string memory r = string.concat(".", vm.envOr("REACTIVE_KEY", string("lasna")));
        uint256[] memory ids = new uint256[](2);
        Copier.Chain[] memory chains = new Copier.Chain[](2);
        for (uint256 i; i < 2; ++i) {
            string memory k = keys[i];
            ids[i] = vm.parseJsonUint(book, string.concat(k, ".chainId"));
            chains[i] = Copier.Chain({
                copyExecutor: vm.parseJsonAddress(book, string.concat(k, ".copyExecutor")),
                posm: vm.parseJsonAddress(book, string.concat(k, ".positionManager")),
                poolManager: vm.parseJsonAddress(book, string.concat(k, ".poolManager")),
                router: vm.parseJsonAddress(book, string.concat(k, ".universalRouter")),
                usdc: vm.parseJsonAddress(book, string.concat(k, ".usdc")),
                weth: vm.parseJsonAddress(book, string.concat(k, ".weth"))
            });
        }

        vm.startBroadcast(vm.envUint("PRIVATE_KEY"));
        Copier copier = new Copier{value: vm.envUint("COPIER_FUNDING")}(ids, chains);
        vm.stopBroadcast();

        vm.writeJson(vm.toString(address(copier)), BOOK, string.concat(r, ".copier"));
        console2.log("Copier", address(copier));
    }
}
