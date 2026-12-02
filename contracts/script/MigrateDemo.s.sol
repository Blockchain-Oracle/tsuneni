// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {Executor} from "../src/Executor.sol";
import {Kinds, RuleInput, Permits} from "../src/Types.sol";

interface IApprovalAll {
    function setApprovalForAll(address operator, bool approved) external;
}

/// @notice Moves the demo wallet's live rules to this generation's Executor (the positions stay where they are; the
///         old Executor's rules retire with its Watcher). One chain per run: CHAIN_KEY baseSepolia | unichainSepolia.
///         Env: PRIVATE_KEY, CHAIN_KEY, BUDGET (wei, the gas budget top-up sent with the rules).
contract MigrateDemo is Script {
    string constant BOOK = "../packages/shared/addresses/testnet.json";

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        string memory chainKey = vm.envString("CHAIN_KEY");
        string memory book = vm.readFile(BOOK);
        Executor executor = Executor(payable(vm.parseJsonAddress(book, string.concat(".", chainKey, ".executor"))));
        bool base = keccak256(bytes(chainKey)) == keccak256("baseSepolia");

        RuleInput[] memory xs = new RuleInput[](base ? 2 : 1);
        // Keep in range, swap-free, a buffer of one 40-tick spacing: Base #34584, Unichain #8146
        xs[0] = _keep(base ? 34584 : 8146);
        if (base) {
            // Exit #34582 when the second Base pool (0.20 %) falls to tick 194,960
            RuleInput memory x;
            (x.trigger, x.action, x.slippageBps, x.maxDrift, x.buffer) = (Kinds.BELOW, Kinds.EXIT, 50, 600, 20);
            (x.tokenId, x.below, x.triggerPool) = (34582, 194960, 0x4ee8917e60950202d2786d8728efcb96fe8b2bc409079f4e43c6bf733484c8f1);
            xs[1] = x;
        }

        vm.startBroadcast(pk);
        IApprovalAll(address(executor.posm())).setApprovalForAll(address(executor), true);
        Permits memory p;
        uint256[] memory ids = executor.createRules{value: vm.envUint("BUDGET")}(xs, p);
        vm.stopBroadcast();
        for (uint256 i; i < ids.length; ++i) console2.log("rule", ids[i]);
    }

    function _keep(uint256 tokenId) internal pure returns (RuleInput memory x) {
        (x.trigger, x.action, x.slippageBps, x.maxDrift, x.buffer, x.tokenId) = (Kinds.OUT_OF_RANGE, Kinds.RERANGE, 300, 600, 40, tokenId);
    }
}
