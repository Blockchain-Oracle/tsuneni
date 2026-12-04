// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Executor} from "../src/Executor.sol";
import {Kinds, RuleInput, Permits} from "../src/Types.sol";

interface IApprovalAll {
    function setApprovalForAll(address operator, bool approved) external;
}

interface IPermit2Approve {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

/// @dev A generation-4 rule as its Executor returns it (generation 5 added four fields at the end).
struct RuleViewV4 {
    uint32 version;
    uint8 trigger;
    uint8 action;
    uint8 status;
    uint8 payout;
    uint8 options;
    uint16 slippageBps;
    uint16 maxPerDay;
    uint32 interval;
    uint48 lastAt;
    uint48 expiresAt;
    int24 lower;
    int24 upper;
    int24 below;
    int24 above;
    int24 trail;
    int24 buffer;
    int24 maxDrift;
    int24 ref;
    int24 triggerTick;
    int24 actionTick;
    int24 targetTick;
    uint256 tokenId;
    uint256 triggerChainId;
    bytes32 triggerPool;
    bytes32 actionPool;
    uint256 next;
    address tokenIn;
    uint128 amount;
    uint128 limit;
    uint128 spent;
    uint128 minFees;
    uint256 destChainId;
    bytes32 targetPool;
    bytes32 moveId;
    uint16 maxFeeBps;
    uint16 targetBps;
    uint16 driftBps;
    uint128 spent1;
    uint32 wait;
    uint64 maxGasPrice;
}

interface IExecutorV4 {
    function getRule(uint256 ruleId) external view returns (address, uint16, uint32, RuleViewV4 memory);
    function setRuleActive(uint256 ruleId, bool active) external;
}

/// @notice Copies an owner's live rules from an earlier Executor generation to this chain's current one, with the
///         same settings (the positions stay where they are), then pauses the old ones so two Executors never act on
///         one position. One chain per run.
///         Env: PRIVATE_KEY (the rules' owner), CHAIN_KEY (baseSepolia | unichainSepolia), OLD_EXECUTOR, RULE_IDS
///         (comma-separated), BUDGET (wei, the gas budget sent with the rules), PAUSE_OLD (default true).
///         A token order swaps in a pool from the book (testPool, triggerPool, loop, bench, tryPools[0..1]); Moves
///         and chained steps are not carried (none were live when generation 5 shipped).
contract MigrateRules is Script {
    using PoolIdLibrary for PoolKey;

    string constant BOOK = "../packages/shared/addresses/testnet.json";
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address owner = vm.addr(pk);
        string memory k = string.concat(".", vm.envString("CHAIN_KEY"));
        string memory book = vm.readFile(BOOK);
        Executor executor = Executor(payable(vm.parseJsonAddress(book, string.concat(k, ".executor"))));
        IExecutorV4 old = IExecutorV4(vm.envAddress("OLD_EXECUTOR"));
        uint256[] memory ids = vm.envUint("RULE_IDS", ",");
        bool pauseOld = vm.envOr("PAUSE_OLD", true);

        RuleInput[] memory xs = new RuleInput[](ids.length);
        for (uint256 i; i < ids.length; ++i) {
            (address o,,, RuleViewV4 memory v) = old.getRule(ids[i]);
            require(o == owner, "not the owner's rule");
            require(v.status == Kinds.ACTIVE || v.status == Kinds.PAUSED, "not live");
            require(v.next == 0 && v.action != Kinds.MOVE, "chains and Moves are not carried");
            xs[i] = _input(v, book, k);
        }

        vm.startBroadcast(pk);
        IApprovalAll(address(executor.posm())).setApprovalForAll(address(executor), true);
        for (uint256 i; i < xs.length; ++i) {
            if (xs[i].tokenIn != address(0)) {
                IPermit2Approve(PERMIT2).approve(xs[i].tokenIn, address(executor), type(uint160).max, type(uint48).max);
            }
        }
        Permits memory p;
        uint256[] memory created = executor.createRules{value: vm.envUint("BUDGET")}(xs, p);
        if (pauseOld) {
            for (uint256 i; i < ids.length; ++i) old.setRuleActive(ids[i], false);
        }
        vm.stopBroadcast();
        for (uint256 i; i < created.length; ++i) console2.log("old rule", ids[i], "is now", created[i]);
    }

    function _input(RuleViewV4 memory v, string memory book, string memory k) internal view returns (RuleInput memory x) {
        (x.trigger, x.action, x.payout, x.options) = (v.trigger, v.action, v.payout, v.options);
        (x.slippageBps, x.maxPerDay, x.interval) = (v.slippageBps, v.maxPerDay, v.interval);
        x.expiresAt = v.expiresAt != 0 && v.expiresAt <= block.timestamp ? 0 : v.expiresAt;
        (x.below, x.above, x.trail, x.buffer, x.maxDrift) = (v.below, v.above, v.trail, v.buffer, v.maxDrift);
        x.tokenId = v.tokenId;
        x.triggerChainId = v.triggerChainId == block.chainid ? 0 : v.triggerChainId;
        x.triggerPool = v.triggerPool == v.actionPool ? bytes32(0) : v.triggerPool;
        (x.minFees, x.targetBps, x.driftBps, x.wait, x.maxGasPrice) = (v.minFees, v.targetBps, v.driftBps, v.wait, v.maxGasPrice);
        if (v.action == Kinds.SWAP || v.action == Kinds.REBALANCE) {
            x.orderPool = _bookKey(book, k, v.actionPool);
            x.tokenIn = v.tokenIn;
            x.amount = v.amount;
            // what is left of a token order's limit; a Rebalance's caps stand as set
            x.limit = v.action == Kinds.SWAP && v.limit != 0 ? v.limit - v.spent : v.limit;
        }
    }

    /// @dev The book's pool whose id is `id`.
    function _bookKey(string memory book, string memory k, bytes32 id) internal view returns (PoolKey memory key) {
        string[6] memory names = ["testPool", "triggerPool", "loop", "bench", "tryPools[0]", "tryPools[1]"];
        for (uint256 i; i < names.length; ++i) {
            string memory p = string.concat(k, ".", names[i]);
            if (!vm.keyExistsJson(book, string.concat(p, ".poolId"))) continue;
            if (vm.parseJsonBytes32(book, string.concat(p, ".poolId")) != id) continue;
            key = PoolKey(
                Currency.wrap(vm.parseJsonAddress(book, string.concat(p, ".currency0"))),
                Currency.wrap(vm.parseJsonAddress(book, string.concat(p, ".currency1"))),
                uint24(vm.parseJsonUint(book, string.concat(p, ".fee"))),
                int24(int256(vm.parseJsonUint(book, string.concat(p, ".tickSpacing")))),
                IHooks(vm.parseJsonAddress(book, string.concat(p, ".hooks")))
            );
            require(PoolId.unwrap(key.toId()) == id, "book key mismatch");
            return key;
        }
        revert("pool not in the book");
    }
}
