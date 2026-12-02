// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AbstractReactive} from "@reactive/src/base/AbstractReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {Executor} from "./Executor.sol";

/// @title Tsuneni Watcher
/// @notice The reactive contract on Reactive Network: it mirrors every rule from the Executor's events, watches
///         the `Swap` events of each pool that has a rule, and when a rule's condition holds it asks Reactive to
///         call the Executor back. One request per rule at a time: the Executor's `Ack` clears it, a cron tick
///         times it out, and failures back off. It never decides anything the Executor won't re-check on-chain.
contract Watcher is AbstractReactive {
    // ---------------------------------------------------------------- event topics

    /// @dev Uniswap v4 `Swap(PoolId indexed id, address indexed sender, int128 amount0, int128 amount1,
    ///      uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)` (v4-core IPoolManager.sol L91–100).
    uint256 internal constant SWAP_TOPIC = uint256(keccak256("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)"));
    uint256 internal immutable RULE_SAVED_TOPIC = uint256(Executor.RuleSaved.selector);
    uint256 internal immutable ACK_TOPIC = uint256(Executor.Ack.selector);
    uint256 internal immutable BUDGET_TOPIC = uint256(Executor.BudgetChanged.selector);
    uint256 internal immutable CHARGED_TOPIC = uint256(Executor.Charged.selector);
    address internal constant CRON_EMITTER = 0x0000000000000000000000000000000000fffFfF;
    uint256 internal constant CRON100_TOPIC = 0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70;

    uint8 internal constant STATUS_DONE = 0;
    uint8 internal constant STATUS_FAILED = 2;
    uint8 public constant KIND_KEEP_IN_RANGE = 1;

    uint256 public constant MAX_RULES_PER_POOL = 64;
    uint256 public constant MAX_SENDS_PER_REACTION = 4;
    uint8 public constant MAX_BACKOFF_SHIFT = 6;

    // ---------------------------------------------------------------- settings

    uint256 public immutable actionChainId;
    address public immutable executor;
    address public immutable poolManager;
    address public owner;
    bool public paused;
    uint64 public callbackGas;
    uint64 public ackTimeoutBlocks;
    uint64 public minGapBlocks;
    uint8 public maxAttempts;

    // ---------------------------------------------------------------- the mirror

    struct RuleMirror {
        address owner;
        uint32 version;
        uint8 kind;
        bool active;
        int24 lower;
        int24 upper;
        int24 maxDrift;
        int24 buffer;
        uint16 maxPerDay;
        uint16 doneToday;
        uint32 day;
        bytes32 poolId;
        uint256 tokenId;
        uint64 inFlight;
        uint64 sentAt;
        uint64 timedOut;
        uint8 attempts;
        uint8 failures;
    }

    mapping(uint256 => RuleMirror) public rules;
    mapping(bytes32 => uint256[]) internal _poolRules;
    mapping(uint256 => uint256) internal _poolIndex; // ruleId => 1-based index in its pool's list
    mapping(address => uint256) public budgetMirror;
    uint256[] internal _inFlight;
    bool public cronOn;
    /// @dev Unique per deployment, so a late ack addressed to an earlier Watcher can't match one of ours.
    uint64 public lastRequestId;

    event RuleMirrored(uint256 indexed ruleId, uint32 version, bool active, uint256 tokenId);
    event Requested(uint256 indexed ruleId, uint64 indexed requestId, uint256 tokenId, int24 tick);
    event AckReceived(uint256 indexed ruleId, uint64 indexed requestId, uint8 status, uint8 reason, bool late);
    event TimedOut(uint256 indexed ruleId, uint64 indexed requestId, uint8 attempts);
    event PoolWatched(bytes32 indexed poolId, bool watched);

    error NotOwner();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(
        uint256 actionChainId_,
        address executor_,
        address poolManager_,
        uint64 callbackGas_,
        uint64 ackTimeoutBlocks_
    ) payable {
        owner = msg.sender;
        actionChainId = actionChainId_;
        executor = executor_;
        poolManager = poolManager_;
        callbackGas = callbackGas_;
        ackTimeoutBlocks = ackTimeoutBlocks_;
        minGapBlocks = 2;
        maxAttempts = 3;
        lastRequestId = uint64(block.number) << 24;
        SYSTEM.subscribe(actionChainId_, executor_, RULE_SAVED_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(actionChainId_, executor_, ACK_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(actionChainId_, executor_, BUDGET_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(actionChainId_, executor_, CHARGED_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    // ---------------------------------------------------------------- react

    function react(LogRecord calldata log) external onlySystem {
        if (log.chainId == actionChainId && log.contractAddress == executor) {
            if (log.topic0 == RULE_SAVED_TOPIC) _onRule(log);
            else if (log.topic0 == ACK_TOPIC) _onAck(log);
            else if (log.topic0 == BUDGET_TOPIC) _onBudget(log);
            else if (log.topic0 == CHARGED_TOPIC) _onCharged(log);
        } else if (log.chainId == actionChainId && log.contractAddress == poolManager && log.topic0 == SWAP_TOPIC) {
            _onSwap(log);
        } else if (log.contractAddress == CRON_EMITTER && log.topic0 == CRON100_TOPIC) {
            _onTick();
        }
    }

    function _onRule(LogRecord calldata log) internal {
        uint256 ruleId = log.topic1;
        (
            uint32 version,
            uint8 kind,
            bool active,
            uint256 tokenId,
            int24 lower,
            int24 upper,
            int24 tick,
            int24 maxDrift,
            int24 buffer,
            uint16 maxPerDay
        ) = abi.decode(log.data, (uint32, uint8, bool, uint256, int24, int24, int24, int24, int24, uint16));
        RuleMirror storage m = rules[ruleId];
        if (m.owner != address(0) && version < m.version) return; // an older event arriving late
        bytes32 poolId = bytes32(log.topic3);
        if (m.owner == address(0)) {
            m.owner = address(uint160(log.topic2));
            m.kind = kind;
        }
        m.version = version;
        m.tokenId = tokenId;
        m.lower = lower;
        m.upper = upper;
        m.maxDrift = maxDrift;
        m.buffer = buffer;
        m.maxPerDay = maxPerDay;
        _setPool(ruleId, m, poolId, active);
        m.active = active;
        emit RuleMirrored(ruleId, version, active, tokenId);
        // A rule saved while the price is already past its trigger acts at once.
        if (active && _triggered(m, tick)) _maybeSend(ruleId, m, tick);
    }

    function _onSwap(LogRecord calldata log) internal {
        if (paused) return;
        bytes32 poolId = bytes32(log.topic1);
        (,,,, int24 tick,) = abi.decode(log.data, (int128, int128, uint160, uint128, int24, uint24));
        uint256[] storage list = _poolRules[poolId];
        uint256 sent;
        for (uint256 i; i < list.length && sent < MAX_SENDS_PER_REACTION; ++i) {
            RuleMirror storage m = rules[list[i]];
            if (m.active && _triggered(m, tick) && _maybeSend(list[i], m, tick)) ++sent;
        }
    }

    function _onAck(LogRecord calldata log) internal {
        uint64 requestId = uint64(log.topic1);
        uint256 ruleId = log.topic2;
        (uint8 status, uint8 reason, uint256 tokenId, int24 lower, int24 upper) =
            abi.decode(log.data, (uint8, uint8, uint256, int24, int24));
        RuleMirror storage m = rules[ruleId];
        if (requestId != 0 && requestId == m.inFlight) {
            m.inFlight = 0;
            _dropInFlight(ruleId);
            emit AckReceived(ruleId, requestId, status, reason, false);
        } else if (requestId != 0 && requestId == m.timedOut) {
            m.timedOut = 0; // the request ran after all
            emit AckReceived(ruleId, requestId, status, reason, true);
        } else {
            return;
        }
        if (status == STATUS_DONE) {
            uint32 today = uint32(block.timestamp / 1 days);
            if (m.day != today) {
                m.day = today;
                m.doneToday = 0;
            }
            ++m.doneToday;
            m.tokenId = tokenId; // lineage: the rule now follows the new position
            m.lower = lower;
            m.upper = upper;
            m.attempts = 0;
            m.failures = 0;
        } else if (status == STATUS_FAILED) {
            if (m.failures < MAX_BACKOFF_SHIFT) ++m.failures;
            if (++m.attempts >= maxAttempts) m.active = false; // auto-paused; the owner resumes on the Executor
        }
    }

    function _onBudget(LogRecord calldata log) internal {
        (uint256 balance,) = abi.decode(log.data, (uint256, uint256));
        budgetMirror[address(uint160(log.topic1))] = balance;
    }

    function _onCharged(LogRecord calldata log) internal {
        address user = address(uint160(log.topic1));
        if (user == address(0)) return; // the float paid
        (,, uint256 balance) = abi.decode(log.data, (uint256, uint256, uint256));
        budgetMirror[user] = balance;
    }

    /// @dev Cron drives timeouts only; it's subscribed while something is in flight.
    function _onTick() internal {
        uint256 i;
        while (i < _inFlight.length) {
            uint256 ruleId = _inFlight[i];
            RuleMirror storage m = rules[ruleId];
            if (m.inFlight != 0 && block.number >= uint256(m.sentAt) + ackTimeoutBlocks) {
                emit TimedOut(ruleId, m.inFlight, m.attempts + 1);
                m.timedOut = m.inFlight;
                m.inFlight = 0;
                ++m.attempts;
                _inFlight[i] = _inFlight[_inFlight.length - 1];
                _inFlight.pop();
            } else {
                ++i;
            }
        }
        _syncCron();
    }

    // ---------------------------------------------------------------- deciding and requesting

    function _triggered(RuleMirror storage m, int24 tick) internal view returns (bool) {
        if (m.kind == KIND_KEEP_IN_RANGE) return tick < m.lower - m.buffer || tick >= m.upper + m.buffer;
        return false;
    }

    function _maybeSend(uint256 ruleId, RuleMirror storage m, int24 tick) internal returns (bool) {
        if (paused || m.inFlight != 0 || m.attempts >= maxAttempts) return false;
        if (budgetMirror[m.owner] == 0) return false; // the skip guard: don't call a rule that can't pay
        uint32 today = uint32(block.timestamp / 1 days);
        if (m.day == today && m.doneToday >= m.maxPerDay) return false; // the daily cap, mirrored
        if (m.sentAt != 0 && block.number < uint256(m.sentAt) + (uint256(minGapBlocks) << m.failures)) return false;
        uint64 requestId = ++lastRequestId;
        m.inFlight = requestId;
        m.sentAt = uint64(block.number);
        _inFlight.push(ruleId);
        _syncCron();
        bytes memory payload = abi.encodeWithSignature(
            "execute(address,uint64,uint256,uint32,uint256,int24)",
            address(0), // Reactive replaces this with the Watcher's address
            requestId,
            ruleId,
            m.version,
            m.tokenId,
            tick
        );
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: actionChainId, recipient: executor, gasLimit: callbackGas, payload: payload
            })
        );
        emit Requested(ruleId, requestId, m.tokenId, tick);
        return true;
    }

    // ---------------------------------------------------------------- subscriptions

    function _setPool(uint256 ruleId, RuleMirror storage m, bytes32 poolId, bool active) internal {
        bool listed = _poolIndex[ruleId] != 0;
        if (active && !listed) {
            if (_poolRules[poolId].length >= MAX_RULES_PER_POOL) return;
            if (_poolRules[poolId].length == 0) _watchPool(poolId, true);
            _poolRules[poolId].push(ruleId);
            _poolIndex[ruleId] = _poolRules[poolId].length;
            m.poolId = poolId;
        } else if (!active && listed) {
            uint256[] storage list = _poolRules[m.poolId];
            uint256 idx = _poolIndex[ruleId] - 1;
            uint256 last = list[list.length - 1];
            list[idx] = last;
            _poolIndex[last] = idx + 1;
            list.pop();
            _poolIndex[ruleId] = 0;
            if (list.length == 0) _watchPool(m.poolId, false);
        }
    }

    function _watchPool(bytes32 poolId, bool on) internal {
        if (on) {
            SYSTEM.subscribe(actionChainId, poolManager, SWAP_TOPIC, uint256(poolId), REACTIVE_IGNORE, REACTIVE_IGNORE);
        } else {
            SYSTEM.unsubscribe(actionChainId, poolManager, SWAP_TOPIC, uint256(poolId), REACTIVE_IGNORE, REACTIVE_IGNORE);
        }
        emit PoolWatched(poolId, on);
    }

    function _dropInFlight(uint256 ruleId) internal {
        for (uint256 i; i < _inFlight.length; ++i) {
            if (_inFlight[i] == ruleId) {
                _inFlight[i] = _inFlight[_inFlight.length - 1];
                _inFlight.pop();
                break;
            }
        }
        _syncCron();
    }

    function _syncCron() internal {
        bool want = _inFlight.length != 0;
        if (want == cronOn) return;
        cronOn = want;
        if (want) SYSTEM.subscribe(block.chainid, CRON_EMITTER, CRON100_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        else SYSTEM.unsubscribe(block.chainid, CRON_EMITTER, CRON100_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    // ---------------------------------------------------------------- owner

    function setCallbackGas(uint64 gas_) external onlyOwner {
        callbackGas = gas_;
    }

    function setTimeouts(uint64 ackTimeoutBlocks_, uint64 minGapBlocks_, uint8 maxAttempts_) external onlyOwner {
        ackTimeoutBlocks = ackTimeoutBlocks_;
        minGapBlocks = minGapBlocks_;
        maxAttempts = maxAttempts_;
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
    }

    /// @notice Clears a rule's attempts so it can be called again (after the owner fixed what stopped it).
    function resetRule(uint256 ruleId) external onlyOwner {
        rules[ruleId].attempts = 0;
        rules[ruleId].failures = 0;
    }

    /// @notice Settles any debt with the system contract from this contract's balance. Anyone may call it.
    function coverDebt() external {
        _coverDebt();
    }

    function withdraw(uint256 amount, address payable to) external onlyOwner {
        _pay(to, amount);
    }

    function poolRules(bytes32 poolId) external view returns (uint256[] memory) {
        return _poolRules[poolId];
    }

    function inFlightRules() external view returns (uint256[] memory) {
        return _inFlight;
    }
}
