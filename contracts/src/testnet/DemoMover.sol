// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AbstractReactive} from "@reactive/src/base/AbstractReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";

/// @title DemoMover (Testnet only, on Reactive)
/// @notice Keeps "Watch it live" live: on every Cron1000 tick (about every 17 minutes on Lasna) it asks Reactive to
///         call the demo chain's PriceMover, which moves the demo pool to the next of a few target ticks set to cross
///         the demo wallet's rules in turn. Each move is a real swap, so the Watcher sees it and the rules act, with
///         fresh three-hash proofs. It touches only the demo pool (the PriceMover allowlists it and bounds the step).
contract DemoMover is AbstractReactive {
    address internal constant CRON_EMITTER = 0x0000000000000000000000000000000000fffFfF;
    uint256 internal constant CRON1000_TOPIC = 0xe20b31294d84c3661ddc8f423abb9c70310d0cf172aa2714ead78029b325e3f4;

    address public owner;
    uint256 public immutable demoChainId;
    address public immutable mover;
    PoolKey public pool;
    int24[] public targets;
    uint256 public next;
    bool public paused;
    uint64 public gasLimit = 400_000;

    event Sent(uint256 indexed index, int24 target);

    error NotOwner();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(uint256 demoChainId_, address mover_, PoolKey memory pool_, int24[] memory targets_) payable {
        owner = msg.sender;
        demoChainId = demoChainId_;
        mover = mover_;
        pool = pool_;
        targets = targets_;
        SYSTEM.subscribe(block.chainid, CRON_EMITTER, CRON1000_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function react(LogRecord calldata log) external onlySystem {
        if (log.contractAddress != CRON_EMITTER || log.topic0 != CRON1000_TOPIC || paused) return;
        uint256 n = targets.length;
        if (n == 0) return;
        uint256 i = next % n;
        next = i + 1;
        int24 target = targets[i];
        bytes memory payload = abi.encodeWithSignature(
            "moveByReactive(address,(address,address,uint24,int24,address),int24)",
            address(0), // Reactive replaces this with this contract's address
            pool,
            target
        );
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: demoChainId, recipient: mover, gasLimit: gasLimit, payload: payload
            })
        );
        emit Sent(i, target);
    }

    // ---------------------------------------------------------------- owner

    function setTargets(int24[] calldata targets_) external onlyOwner {
        targets = targets_;
        next = 0;
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
    }

    function setGasLimit(uint64 gasLimit_) external onlyOwner {
        gasLimit = gasLimit_;
    }

    function targetCount() external view returns (uint256) {
        return targets.length;
    }

    function withdraw(uint256 amount, address payable to) external onlyOwner {
        _pay(to, amount);
    }

    function coverDebt() external {
        _coverDebt();
    }
}
