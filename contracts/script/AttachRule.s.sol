// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {Executor} from "../src/Executor.sol";

interface I721 {
    function setApprovalForAll(address, bool) external;
}

/// @notice Points an action chain's Executor at its Watcher, approves it on the caller's positions, and attaches
///         a Keep-in-range rule (with a small budget) to an existing position. Env: PRIVATE_KEY, CHAIN_KEY, TOKEN_ID.
contract AttachRule is Script {
    string constant BOOK = "../packages/shared/addresses/testnet.json";

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        string memory chainKey = vm.envString("CHAIN_KEY");
        uint256 tokenId = vm.envUint("TOKEN_ID");
        string memory book = vm.readFile(BOOK);
        Executor executor = Executor(payable(vm.parseJsonAddress(book, string.concat(".", chainKey, ".executor"))));
        address watcher = vm.parseJsonAddress(book, string.concat(".", chainKey, ".watcher"));

        vm.startBroadcast(pk);
        executor.setWatcher(watcher);
        I721(address(executor.posm())).setApprovalForAll(address(executor), true);
        Executor.RuleInput[] memory inputs = new Executor.RuleInput[](1);
        inputs[0] = Executor.RuleInput({kind: 1, tokenId: tokenId, maxDrift: 400, slippageBps: 300, buffer: 0, maxPerDay: 0});
        uint256 ruleId = executor.createRules{value: 0.0001 ether}(inputs, Executor.PermitForAll(0, 0, ""))[0];
        vm.stopBroadcast();

        vm.writeJson(vm.toString(ruleId), BOOK, string.concat(".", chainKey, ".testPool.s01RuleId"));
        vm.writeJson(vm.toString(tokenId), BOOK, string.concat(".", chainKey, ".testPool.s01TokenId"));
        console2.log("ruleId", ruleId);
    }
}
