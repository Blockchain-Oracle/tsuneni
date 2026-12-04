// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AbstractReactive} from "@reactive/src/base/AbstractReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {Kinds, Reasons, RuleView, RuleSaved, Ack, BudgetChanged, Charged} from "./Types.sol";

/// @title Tsuneni Watcher
/// @notice The one reactive contract per mode on Reactive Network. It mirrors every rule from the Executors on
///         each action chain, watches the `Swap` events of every pool a live rule triggers on or acts in (on any
///         of those chains), and when a rule's trigger holds it asks Reactive to call that rule's Executor back.
///         One request per rule and per position at a time (exits go first): the Executor's `Ack` clears it, a
///         cron tick times it out, and failures back off and finally pause the rule here. It never decides
///         anything the Executor won't re-check on-chain, and it carries only ids and observed ticks.
contract Watcher is AbstractReactive {
    // ---------------------------------------------------------------- event topics

    /// @dev Uniswap v4 `Swap(PoolId indexed id, address indexed sender, int128 amount0, int128 amount1,
    ///      uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)` (v4-core IPoolManager.sol).
    uint256 internal constant SWAP_TOPIC =
        uint256(keccak256("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)"));
    uint256 internal immutable RULE_SAVED_TOPIC = uint256(RuleSaved.selector);
    uint256 internal immutable ACK_TOPIC = uint256(Ack.selector);
    uint256 internal immutable BUDGET_TOPIC = uint256(BudgetChanged.selector);
    uint256 internal immutable CHARGED_TOPIC = uint256(Charged.selector);
    address internal constant CRON_EMITTER = 0x0000000000000000000000000000000000fffFfF;
    /// @dev Cron100 (about every 100 Reactive blocks): ack timeouts, only while a request is in flight.
    uint256 internal constant CRON100_TOPIC = 0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70;
    /// @dev Cron1000 (about every 1,000 blocks, ~14 min): schedules, only while one is live. Every tick bills,
    ///      so schedules are also checked whenever their pool trades.
    uint256 internal constant CRON1000_TOPIC = 0xe20b31294d84c3661ddc8f423abb9c70310d0cf172aa2714ead78029b325e3f4;
    /// @dev Cron10 (about every 10 blocks, ~10 s on Lasna): rules waiting out their wait time, only while one is.
    uint256 internal constant CRON10_TOPIC = 0x04463f7c1651e6b9774d7f85c85bb94654e3c46ca79b0c16fb16d4183307b687;

    uint256 public constant MAX_RULES_PER_POOL = 24; // a full pool crossed at once measured 857k of the 900k reaction cap at 32
    uint256 public constant MAX_SENDS_PER_REACTION = 4;
    uint8 public constant MAX_BACKOFF_SHIFT = 6;

    // ---------------------------------------------------------------- settings

    struct Chain {
        address executor;
        address poolManager;
    }

    address public owner;
    bool public paused;
    bool public guardPools; // Mainnet: watch only listed pools
    uint64 public ackTimeoutBlocks;
    uint64 public minGapBlocks;
    uint8 public maxAttempts;
    uint256 public scheduleCron;
    mapping(uint256 => Chain) public chains;
    uint256[] public chainList;
    /// @notice Callback gas per action kind (index = action), measured through the proxy path.
    uint64[8] public gasFor;
    mapping(bytes32 => bool) public allowedPool;
    /// @notice The least budget worth calling a rule for, per action chain (its typical callback fee).
    mapping(uint256 => uint256) public minBudget;

    // ---------------------------------------------------------------- the mirror

    struct Mirror {
        address owner;
        uint32 version;
        uint8 trigger;
        uint8 action;
        uint8 status;
        uint8 attempts;
        uint8 failures;
        bool listed; // on its trigger pool's list
        bool actionRef; // holds a subscription to its action pool (for the drift tick)
        bool scheduled;
        uint16 maxPerDay;
        uint16 doneToday;
        uint32 day;
        uint32 interval;
        uint48 lastAt;
        uint48 expiresAt;
        int24 best;
        bool bestSet;
        int24 lower;
        int24 upper;
        int24 below;
        int24 above;
        int24 trail;
        int24 buffer;
        uint64 seq;
        uint64 inFlight;
        uint64 sentAt;
        uint64 timedOut;
        uint64 chainId;
        uint256 ruleId;
        uint256 tokenId;
        uint256 triggerChainId;
        bytes32 triggerPool;
        bytes32 actionPool;
        bytes32 targetPool; // a Move's destination pool (its tick bounds where the position opens)
        uint64 targetChainId;
        bool targetRef;
        uint32 wait; // seconds the trigger must hold before the request goes out
        uint48 crossedAt; // when the trigger was first seen holding (0 = not waiting)
        int24 crossTick;
    }

    struct Pool {
        uint32 triggerRefs;
        uint32 actionRefs;
        uint32 trailing;
        int24 lastTick;
        bool known;
        bool bandValid;
        int24 bandLo; // no listed rule triggers while bandLo < tick < bandHi
        int24 bandHi;
        uint48 nextDue; // the soonest schedule on this pool
        uint32 waiting; // rules on this pool waiting out their wait time: every swap must re-check them
    }

    mapping(bytes32 => Mirror) internal _rules; // key: (chainId, ruleId)
    mapping(bytes32 => Pool) public pools; // key: (chainId, poolId)
    mapping(bytes32 => bytes32[]) internal _poolRules;
    mapping(bytes32 => uint256) internal _poolIndex; // 1-based
    mapping(bytes32 => uint256) public budgets; // key: (chainId, owner)
    mapping(bytes32 => uint256) internal _budgetAt; // (block << 32 | log index) of the balance mirrored
    mapping(bytes32 => uint64) public positionLock; // key: (chainId, tokenId) => request in flight
    mapping(uint64 => bytes32) internal _lockOf;
    bytes32[] internal _inFlight;
    bytes32[] internal _scheduled;
    mapping(bytes32 => uint256) internal _scheduledIndex; // 1-based
    bool public fastCronOn;
    bool public slowCronOn;
    bool public waitCronOn;
    bytes32[] internal _waiting;
    mapping(bytes32 => uint256) internal _waitingIndex; // 1-based
    /// @dev Unique per deployment, so a late ack addressed to an earlier Watcher can't match one of ours.
    uint64 public lastRequestId;

    event RuleMirrored(uint256 indexed chainId, uint256 indexed ruleId, uint32 version, uint8 status, uint256 tokenId);
    event Requested(
        uint256 indexed chainId,
        uint256 indexed ruleId,
        uint64 indexed requestId,
        uint256 tokenId,
        int24 tick,
        uint48 crossedAt // when the trigger first held, for a rule with a wait time (0 = it acted at once)
    );
    /// @notice A trigger held and the rule is waiting out its wait time; it acts at `dueAt` if the price still holds.
    event Waiting(uint256 indexed chainId, uint256 indexed ruleId, int24 tick, uint48 dueAt);
    /// @notice The price came back during the wait: nothing was sent and nothing was charged.
    event WaitCleared(uint256 indexed chainId, uint256 indexed ruleId, int24 tick);
    /// @notice An expired rule let go of its pool slot (renewing it lists it again).
    event RuleExpired(uint256 indexed chainId, uint256 indexed ruleId);
    event AckSeen(uint256 indexed chainId, uint256 indexed ruleId, uint64 indexed requestId, uint8 status, uint8 reason, bool late);
    event TimedOut(uint256 indexed chainId, uint256 indexed ruleId, uint64 indexed requestId, uint8 attempts);
    event PoolWatched(uint256 indexed chainId, bytes32 indexed poolId, bool watched);
    event PoolNotListed(uint256 indexed chainId, bytes32 indexed poolId, uint256 ruleId);

    error NotOwner();
    error BadChain();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    /// @param chainIds_ The action chains this mode serves (Testnet: Base Sepolia and Unichain Sepolia).
    /// @param guardPools_ Mainnet: watch only pools the owner lists (fixed at deploy, so nothing is watched first).
    constructor(
        uint256[] memory chainIds_,
        address[] memory executors_,
        address[] memory poolManagers_,
        bool guardPools_
    ) payable {
        owner = msg.sender;
        guardPools = guardPools_;
        ackTimeoutBlocks = 300;
        minGapBlocks = 2;
        maxAttempts = 3;
        scheduleCron = CRON1000_TOPIC;
        // measured on a fork (test_gasPerAction) plus the proxy's ~135k overhead and headroom; the proxy charges
        // the gas used, not the limit, so headroom costs nothing
        gasFor[Kinds.RERANGE] = 1_300_000; // 723k swap-free, more when centred with a swap
        gasFor[Kinds.EXIT] = 900_000; // 413k with the swap to one token
        gasFor[Kinds.COLLECT] = 700_000; // 331k
        gasFor[Kinds.COMPOUND] = 900_000; // 405k with the rebalancing swap
        gasFor[Kinds.SWAP] = 700_000; // 300k
        gasFor[Kinds.MOVE] = 1_300_000; // same chain: burn, swap, mint, carry; cross-chain: burn, swap, Across deposit
        gasFor[Kinds.REBALANCE] = 700_000;
        lastRequestId = uint64(block.number) << 24;
        for (uint256 i; i < chainIds_.length; ++i) {
            _addChain(chainIds_[i], executors_[i], poolManagers_[i]);
        }
    }

    // ---------------------------------------------------------------- react

    function react(LogRecord calldata log) external onlySystem {
        Chain storage ch = chains[log.chainId];
        if (log.contractAddress == CRON_EMITTER) {
            if (log.topic0 == CRON100_TOPIC || log.topic0 == CRON10_TOPIC || log.topic0 == scheduleCron) _onTick();
        } else if (ch.executor != address(0) && log.contractAddress == ch.executor) {
            if (log.topic0 == RULE_SAVED_TOPIC) _onRule(log);
            else if (log.topic0 == ACK_TOPIC) _onAck(log);
            else if (log.topic0 == BUDGET_TOPIC) _onBudget(log);
            else if (log.topic0 == CHARGED_TOPIC) _onCharged(log);
        } else if (log.contractAddress == ch.poolManager && log.topic0 == SWAP_TOPIC) {
            _onSwap(log);
        }
    }

    function _onRule(LogRecord calldata log) internal {
        uint256 chainId = log.chainId;
        uint256 ruleId = log.topic1;
        (uint64 seq, RuleView memory v) = abi.decode(log.data, (uint64, RuleView));
        bytes32 rk = _key(chainId, ruleId);
        Mirror storage m = _rules[rk];
        if (m.seq != 0 && seq <= m.seq) return; // a late event: a newer state is already mirrored
        bool fresh = m.owner == address(0) || v.version != m.version;
        if (m.owner != address(0) && (v.triggerPool != m.triggerPool || v.actionPool != m.actionPool)) {
            // a Move carried it to another pool: let go of the old pools (and any wait there) before watching the new
            if (m.crossedAt != 0) _endWait(rk, m);
            _list(rk, m, _key(m.triggerChainId, m.triggerPool), _key(chainId, m.actionPool), false);
            m.triggerChainId = v.triggerChainId;
            m.triggerPool = v.triggerPool;
            m.actionPool = v.actionPool;
        }
        if (m.owner == address(0)) {
            m.owner = address(uint160(log.topic2));
            m.chainId = uint64(chainId);
            m.ruleId = ruleId;
            m.triggerChainId = v.triggerChainId;
            m.triggerPool = v.triggerPool;
            m.actionPool = v.actionPool;
            m.targetPool = v.targetPool;
            m.targetChainId = uint64(v.destChainId);
        }
        m.seq = seq;
        m.version = v.version;
        m.trigger = v.trigger;
        m.action = v.action;
        m.status = v.status;
        m.maxPerDay = v.maxPerDay;
        m.interval = v.interval;
        m.expiresAt = v.expiresAt;
        if (v.lastAt > m.lastAt) m.lastAt = v.lastAt; // never reset by a re-announcement
        m.lower = v.lower;
        m.upper = v.upper;
        m.below = v.below;
        m.above = v.above;
        m.trail = v.trail;
        m.buffer = v.buffer;
        m.tokenId = v.tokenId;
        m.wait = v.wait;
        if (fresh) {
            m.attempts = 0; // an edit or renewal clears the auto-pause
            m.failures = 0;
            if (m.crossedAt != 0) _endWait(rk, m); // an edited rule waits afresh
        }

        bytes32 tpk = _key(v.triggerChainId, v.triggerPool);
        bytes32 apk = _key(chainId, v.actionPool);
        _setTick(pools[apk], v.actionTick);
        bool local = v.triggerChainId == chainId;
        if (local) _setTick(pools[tpk], v.triggerTick);
        if (v.action == Kinds.MOVE && v.destChainId == chainId) _setTick(pools[_key(chainId, v.targetPool)], v.targetTick);
        if (fresh && v.trigger == Kinds.TRAILING) {
            // a trail (re)starts from the price when it was saved
            m.bestSet = local || pools[tpk].known;
            m.best = local ? v.ref : pools[tpk].lastTick;
        }

        bool live = v.status == Kinds.ACTIVE && (v.expiresAt == 0 || v.expiresAt > block.timestamp);
        if (!live && m.crossedAt != 0) _endWait(rk, m);
        _list(rk, m, tpk, apk, live);
        emit RuleMirrored(chainId, ruleId, v.version, v.status, v.tokenId);

        // a rule saved while the price is already past its trigger (or a schedule already due) acts at once
        if (!m.listed || paused) return;
        if (Kinds.isTimed(m.trigger)) {
            if (block.timestamp >= uint256(m.lastAt) + m.interval) _maybeSend(rk, m, pools[apk].lastTick);
        } else if (pools[tpk].known) {
            int24 tick = pools[tpk].lastTick;
            if (_trig(m, tick)) _maybeSend(rk, m, tick);
        }
    }

    function _onSwap(LogRecord calldata log) internal {
        bytes32 pk = _key(log.chainId, bytes32(log.topic1));
        Pool storage p = pools[pk];
        if (p.triggerRefs == 0 && p.actionRefs == 0) return;
        (,,,, int24 tick,) = abi.decode(log.data, (int128, int128, uint160, uint128, int24, uint24));
        _setTick(p, tick);
        if (paused || p.triggerRefs == 0) return;
        // most swaps land inside every rule's quiet band: nothing to do
        if (
            p.bandValid && tick > p.bandLo && tick < p.bandHi && p.trailing == 0 && p.waiting == 0
                && block.timestamp < p.nextDue
        ) {
            return;
        }
        _scan(pk, p, tick);
    }

    /// @dev Two passes over the pool's rules, exits first (they lock the position, so nothing else acts on a
    ///      position that is closing). Recomputes the pool's quiet band and next schedule on the way.
    function _scan(bytes32 pk, Pool storage p, int24 tick) internal {
        bytes32[] storage list = _poolRules[pk];
        int24 lo = TickMath.MIN_TICK;
        int24 hi = TickMath.MAX_TICK;
        uint48 due = type(uint48).max;
        uint256 sent;
        // positions with a triggered exit: nothing else acts on them in this scan, even if the exit itself is
        // waiting (in flight or backed off), so a re-range can never jump ahead of a stop-loss
        bytes32[] memory held = new bytes32[](list.length);
        uint256 nHeld;
        bytes32[] memory expired = new bytes32[](list.length);
        uint256 nExpired;
        for (uint256 pass; pass < 2; ++pass) {
            for (uint256 i; i < list.length; ++i) {
                Mirror storage m = _rules[list[i]];
                bool isExit = m.action == Kinds.EXIT;
                if ((pass == 0) != isExit) continue;
                if (m.expiresAt != 0 && block.timestamp > m.expiresAt) {
                    expired[nExpired++] = list[i]; // let go of its slot once the passes are done
                    continue;
                }
                bool hit;
                uint8 trigger = m.trigger;
                if (Kinds.isTimed(trigger)) {
                    uint48 at = m.lastAt + m.interval;
                    if (at < due) due = at;
                    hit = block.timestamp >= at;
                } else {
                    if (trigger == Kinds.TRAILING) {
                        if (!m.bestSet || (m.trail > 0 ? tick > m.best : tick < m.best)) {
                            m.best = tick;
                            m.bestSet = true;
                        }
                    } else {
                        (lo, hi) = _band(m, lo, hi);
                    }
                    hit = _trig(m, tick);
                }
                if (!hit) {
                    if (m.crossedAt != 0) {
                        _endWait(list[i], m); // the price came back during the wait
                        emit WaitCleared(m.chainId, m.ruleId, tick);
                    }
                    continue;
                }
                bytes32 lock = _key(uint256(m.chainId), bytes32(m.tokenId));
                if (isExit) {
                    held[nHeld++] = lock;
                } else if (Kinds.isPositionAction(m.action) && _isHeld(held, nHeld, lock)) {
                    continue;
                }
                if (sent < MAX_SENDS_PER_REACTION && _maybeSend(list[i], m, tick)) ++sent;
            }
        }
        p.bandLo = lo;
        p.bandHi = hi;
        p.nextDue = due;
        p.bandValid = true;
        for (uint256 k; k < nExpired; ++k) _expire(expired[k]);
    }

    /// @dev Lets an expired rule go: off its pool's list and every other list, so it holds no slot.
    function _expire(bytes32 rk) internal {
        Mirror storage m = _rules[rk];
        if (m.crossedAt != 0) _endWait(rk, m);
        if (m.listed || m.scheduled) {
            _list(rk, m, _key(m.triggerChainId, m.triggerPool), _key(uint256(m.chainId), m.actionPool), false);
        }
        emit RuleExpired(m.chainId, m.ruleId);
    }

    function _isHeld(bytes32[] memory held, uint256 n, bytes32 lock) internal pure returns (bool) {
        for (uint256 i; i < n; ++i) {
            if (held[i] == lock) return true;
        }
        return false;
    }

    function _onAck(LogRecord calldata log) internal {
        uint64 requestId = uint64(log.topic1);
        if (requestId == 0) return; // the owner ran it themselves
        bytes32 rk = _key(log.chainId, log.topic2);
        (uint8 status, uint8 reason,) = abi.decode(log.data, (uint8, uint8, uint256));
        Mirror storage m = _rules[rk];
        bool late;
        if (requestId == m.inFlight) {
            m.inFlight = 0;
            _dropInFlight(rk);
        } else if (requestId == m.timedOut) {
            m.timedOut = 0; // the request ran after all
            late = true;
        } else {
            return;
        }
        _unlock(requestId);
        if (status == Kinds.DONE) {
            uint32 today = uint32(block.timestamp / 1 days);
            if (m.day != today) {
                m.day = today;
                m.doneToday = 0;
            }
            ++m.doneToday;
            m.attempts = 0;
            m.failures = 0;
            if (Kinds.needsInterval(m.trigger, m.action)) m.lastAt = uint48(block.timestamp);
        } else if (status == Kinds.FAILED) {
            if (m.failures < MAX_BACKOFF_SHIFT) ++m.failures;
            ++m.attempts; // auto-paused here at maxAttempts; an edit or renewal on the Executor clears it
        } else if (
            reason == Reasons.UNDER_THRESHOLD || reason == Reasons.FEES_NOT_HIGHER
                || (reason == Reasons.ORDER_NO_FILL && Kinds.needsInterval(m.trigger, m.action))
        ) {
            // checked (or no fill on a schedule, or a fees check that doesn't move): wait a full interval, as the
            // Executor does
            m.lastAt = uint48(block.timestamp);
        } else if (reason != Reasons.RULE_CHANGED && reason != Reasons.DUPLICATE) {
            // the Executor saw it differently (price back, drift, not yet, no funds): wait longer next time
            if (m.failures < MAX_BACKOFF_SHIFT) ++m.failures;
        }
        emit AckSeen(log.chainId, log.topic2, requestId, status, reason, late);
    }

    function _onBudget(LogRecord calldata log) internal {
        (uint256 balance,) = abi.decode(log.data, (uint256, uint256));
        _setBudget(log, balance);
    }

    function _onCharged(LogRecord calldata log) internal {
        if (log.topic1 == 0) return; // the float paid
        (,, uint256 balance) = abi.decode(log.data, (uint256, uint256, uint256));
        _setBudget(log, balance);
    }

    /// @dev Budget events are applied in source order, so a late one never overwrites a newer balance.
    function _setBudget(LogRecord calldata log, uint256 balance) internal {
        bytes32 k = _key(log.chainId, bytes32(log.topic1));
        uint256 at = (log.blockNumber << 32) | log.logIndex;
        if (at < _budgetAt[k]) return;
        _budgetAt[k] = at;
        budgets[k] = balance;
    }

    /// @dev Cron: ack timeouts, then any schedule that is due.
    function _onTick() internal {
        uint256 i;
        while (i < _inFlight.length) {
            bytes32 rk = _inFlight[i];
            Mirror storage m = _rules[rk];
            if (m.inFlight != 0 && block.number >= uint256(m.sentAt) + ackTimeoutBlocks) {
                emit TimedOut(m.chainId, m.ruleId, m.inFlight, m.attempts + 1);
                _unlock(m.inFlight);
                m.timedOut = m.inFlight;
                m.inFlight = 0;
                if (m.failures < MAX_BACKOFF_SHIFT) ++m.failures;
                if (m.action != Kinds.EXIT) ++m.attempts; // a stop-loss keeps retrying (backed off) while it holds
                _inFlight[i] = _inFlight[_inFlight.length - 1];
                _inFlight.pop();
            } else {
                ++i;
            }
        }
        if (!paused) {
            uint256 sent;
            // waits that are due: act if the trigger pool's latest price still holds, let go if it came back
            uint256 w;
            while (w < _waiting.length && sent < MAX_SENDS_PER_REACTION) {
                bytes32 rk = _waiting[w];
                Mirror storage m = _rules[rk];
                if (block.timestamp < uint256(m.crossedAt) + m.wait) {
                    ++w;
                    continue;
                }
                int24 tick = pools[_key(m.triggerChainId, m.triggerPool)].lastTick;
                if (!_trig(m, tick)) {
                    _endWait(rk, m);
                    emit WaitCleared(m.chainId, m.ruleId, tick);
                } else if (_maybeSend(rk, m, tick)) {
                    ++sent;
                }
                if (_waitingIndex[rk] != 0) ++w; // still waiting (in flight elsewhere, no budget): look again later
            }
            bytes32[] memory gone = new bytes32[](_scheduled.length);
            uint256 nGone;
            for (uint256 j; j < _scheduled.length && sent < MAX_SENDS_PER_REACTION; ++j) {
                Mirror storage m = _rules[_scheduled[j]];
                if (m.expiresAt != 0 && block.timestamp > m.expiresAt) {
                    gone[nGone++] = _scheduled[j];
                    continue;
                }
                if (block.timestamp < uint256(m.lastAt) + m.interval) continue;
                if (_maybeSend(_scheduled[j], m, pools[_key(m.chainId, m.actionPool)].lastTick)) ++sent;
            }
            for (uint256 k; k < nGone; ++k) _expire(gone[k]);
        }
        _syncCron();
    }

    // ---------------------------------------------------------------- deciding and requesting

    function _trig(Mirror storage m, int24 tick) internal view returns (bool) {
        if (m.trigger == Kinds.TRAILING && !m.bestSet) return false;
        return Kinds.triggered(m.trigger, tick, m.lower, m.upper, m.buffer, m.below, m.above, m.trail, m.best);
    }

    /// @dev Narrows (lo, hi) to the ticks where this rule doesn't trigger (in int256, clamped to valid ticks).
    function _band(Mirror storage m, int24 lo, int24 hi) internal view returns (int24, int24) {
        uint8 t = m.trigger;
        if (t == Kinds.OUT_OF_RANGE) {
            int256 a = int256(m.lower) - m.buffer - 1;
            int256 b = int256(m.upper) + m.buffer;
            if (a > lo) lo = a > TickMath.MAX_TICK ? TickMath.MAX_TICK : int24(a);
            if (b < hi) hi = b < TickMath.MIN_TICK ? TickMath.MIN_TICK : int24(b);
        } else {
            if ((t == Kinds.BELOW || t == Kinds.EITHER) && m.below > lo) lo = m.below;
            if ((t == Kinds.ABOVE || t == Kinds.EITHER) && m.above < hi) hi = m.above;
        }
        return (lo, hi);
    }

    function _maybeSend(bytes32 rk, Mirror storage m, int24 tick) internal returns (bool) {
        if (paused || m.status != Kinds.ACTIVE || m.inFlight != 0 || m.attempts >= maxAttempts) return false;
        if (m.expiresAt != 0 && block.timestamp > m.expiresAt) return false;
        uint256 chainId = m.chainId;
        uint256 budget = budgets[_key(chainId, bytes32(uint256(uint160(m.owner))))];
        if (budget == 0 || budget < minBudget[chainId]) return false; // it can't pay: don't call
        if (Kinds.needsInterval(m.trigger, m.action) && block.timestamp < uint256(m.lastAt) + m.interval) {
            return false; // collect, compound and schedules wait their interval whatever triggers them
        }
        if (Kinds.isRecurring(m.trigger, m.action) && m.day == uint32(block.timestamp / 1 days)) {
            if (m.doneToday >= m.maxPerDay) return false; // the daily cap, mirrored
        }
        if (m.sentAt != 0 && block.number < uint256(m.sentAt) + (uint256(minGapBlocks) << m.failures)) return false;
        int24 aux = m.best; // trailing: the best since saved; a Move: its destination pool's tick
        if (m.action == Kinds.MOVE) {
            Pool storage tp = pools[_key(uint256(m.targetChainId), m.targetPool)];
            if (!tp.known) return false; // wait until the destination's price is known
            aux = tp.lastTick;
        }
        bytes32 lock;
        if (Kinds.isPositionAction(m.action)) {
            lock = _key(chainId, bytes32(m.tokenId));
            if (positionLock[lock] != 0) return false; // one action per position at a time
        }
        uint48 crossedAt;
        if (m.wait != 0 && !Kinds.isTimed(m.trigger)) {
            if (m.crossedAt == 0) {
                // the trigger holds for the first time: wait it out, then confirm on a swap or a Cron10 tick
                m.crossedAt = uint48(block.timestamp);
                m.crossTick = tick;
                ++pools[_key(m.triggerChainId, m.triggerPool)].waiting;
                _waiting.push(rk);
                _waitingIndex[rk] = _waiting.length;
                _syncCron();
                emit Waiting(chainId, m.ruleId, tick, uint48(block.timestamp + m.wait));
                return false;
            }
            if (block.timestamp < uint256(m.crossedAt) + m.wait) return false;
            crossedAt = m.crossedAt;
            _endWait(rk, m);
        }
        uint64 requestId = ++lastRequestId;
        m.inFlight = requestId;
        m.sentAt = uint64(block.number);
        if (lock != bytes32(0)) {
            positionLock[lock] = requestId;
            _lockOf[requestId] = lock;
        }
        _inFlight.push(rk);
        _syncCron();
        int24 actionTick = m.triggerChainId == chainId && m.triggerPool == m.actionPool
            ? tick
            : pools[_key(chainId, m.actionPool)].lastTick;

        bytes memory payload = abi.encodeWithSignature(
            "execute(address,uint64,uint256,uint32,uint256,int24,int24,int24)",
            address(0), // Reactive replaces this with the Watcher's address
            requestId,
            m.ruleId,
            m.version,
            m.tokenId,
            tick,
            actionTick,
            aux
        );
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: chainId, recipient: chains[chainId].executor, gasLimit: gasFor[m.action], payload: payload
            })
        );
        emit Requested(chainId, m.ruleId, requestId, m.tokenId, tick, crossedAt);
        return true;
    }

    function _endWait(bytes32 rk, Mirror storage m) internal {
        if (m.crossedAt == 0) return;
        m.crossedAt = 0;
        Pool storage p = pools[_key(m.triggerChainId, m.triggerPool)];
        if (p.waiting != 0) --p.waiting;
        uint256 i = _waitingIndex[rk];
        if (i == 0) return;
        bytes32 last = _waiting[_waiting.length - 1];
        _waiting[i - 1] = last;
        _waitingIndex[last] = i;
        _waiting.pop();
        _waitingIndex[rk] = 0;
        _syncCron();
    }

    // ---------------------------------------------------------------- subscriptions

    /// @dev Keeps a rule on its trigger pool's list (and the schedule list) while it's live, and holds a
    ///      reference to its action pool when that differs, so its drift tick stays current.
    function _list(bytes32 rk, Mirror storage m, bytes32 tpk, bytes32 apk, bool live) internal {
        bool wantList = live;
        if (wantList && guardPools && !allowedPool[tpk]) {
            wantList = false;
            emit PoolNotListed(m.triggerChainId, m.triggerPool, m.ruleId);
        }
        Pool storage tp = pools[tpk];
        tp.bandValid = false;
        if (wantList != m.listed) {
            bytes32[] storage list = _poolRules[tpk];
            if (wantList) {
                if (list.length >= MAX_RULES_PER_POOL) {
                    emit PoolNotListed(m.triggerChainId, m.triggerPool, m.ruleId);
                    return;
                }
                list.push(rk);
                _poolIndex[rk] = list.length;
                if (m.trigger == Kinds.TRAILING) ++tp.trailing;
                _ref(tpk, m.triggerChainId, m.triggerPool, true, true);
            } else {
                uint256 idx = _poolIndex[rk] - 1;
                bytes32 last = list[list.length - 1];
                list[idx] = last;
                _poolIndex[last] = idx + 1;
                list.pop();
                _poolIndex[rk] = 0;
                if (m.trigger == Kinds.TRAILING) --tp.trailing;
                _ref(tpk, m.triggerChainId, m.triggerPool, true, false);
            }
            m.listed = wantList;
        }
        bool wantSchedule = wantList && Kinds.isTimed(m.trigger);
        if (wantSchedule != m.scheduled) {
            if (wantSchedule) {
                _scheduled.push(rk);
                _scheduledIndex[rk] = _scheduled.length;
            } else {
                uint256 idx = _scheduledIndex[rk] - 1;
                bytes32 last = _scheduled[_scheduled.length - 1];
                _scheduled[idx] = last;
                _scheduledIndex[last] = idx + 1;
                _scheduled.pop();
                _scheduledIndex[rk] = 0;
            }
            m.scheduled = wantSchedule;
            _syncCron();
        }
        bool wantAction = wantList && apk != tpk;
        if (wantAction != m.actionRef) {
            _ref(apk, m.chainId, m.actionPool, false, wantAction);
            m.actionRef = wantAction;
        }
        // a Move watches its destination pool too: its tick goes in the callback and bounds the opening price
        bool wantTarget = wantList && m.action == Kinds.MOVE;
        if (wantTarget != m.targetRef) {
            _ref(_key(uint256(m.targetChainId), m.targetPool), m.targetChainId, m.targetPool, false, wantTarget);
            m.targetRef = wantTarget;
        }
    }

    function _ref(bytes32 pk, uint256 chainId, bytes32 poolId, bool trigger, bool add) internal {
        Pool storage p = pools[pk];
        bool before = p.triggerRefs + p.actionRefs != 0;
        if (trigger) p.triggerRefs = add ? p.triggerRefs + 1 : p.triggerRefs - 1;
        else p.actionRefs = add ? p.actionRefs + 1 : p.actionRefs - 1;
        bool now_ = p.triggerRefs + p.actionRefs != 0;
        if (before == now_) return;
        address pm = chains[chainId].poolManager;
        if (pm == address(0)) revert BadChain();
        if (now_) {
            SYSTEM.subscribe(chainId, pm, SWAP_TOPIC, uint256(poolId), REACTIVE_IGNORE, REACTIVE_IGNORE);
        } else {
            SYSTEM.unsubscribe(chainId, pm, SWAP_TOPIC, uint256(poolId), REACTIVE_IGNORE, REACTIVE_IGNORE);
            p.known = false;
        }
        emit PoolWatched(chainId, poolId, now_);
    }

    function _setTick(Pool storage p, int24 tick) internal {
        p.lastTick = tick;
        p.known = true;
    }

    function _unlock(uint64 requestId) internal {
        bytes32 lock = _lockOf[requestId];
        if (lock == bytes32(0)) return;
        if (positionLock[lock] == requestId) delete positionLock[lock];
        delete _lockOf[requestId];
    }

    function _dropInFlight(bytes32 rk) internal {
        for (uint256 i; i < _inFlight.length; ++i) {
            if (_inFlight[i] == rk) {
                _inFlight[i] = _inFlight[_inFlight.length - 1];
                _inFlight.pop();
                break;
            }
        }
        _syncCron();
    }

    /// @dev Cron bills every tick, so each is subscribed only while it has work.
    function _syncCron() internal {
        bool wait = _waiting.length != 0;
        if (wait != waitCronOn) {
            waitCronOn = wait;
            _cron(CRON10_TOPIC, wait);
        }
        bool fast = _inFlight.length != 0;
        bool slow = _scheduled.length != 0;
        if (scheduleCron == CRON100_TOPIC) {
            fast = fast || slow;
            slow = false;
        }
        if (fast != fastCronOn) {
            fastCronOn = fast;
            _cron(CRON100_TOPIC, fast);
        }
        if (slow != slowCronOn) {
            slowCronOn = slow;
            _cron(scheduleCron, slow);
        }
    }

    function _cron(uint256 topic, bool on) internal {
        if (on) SYSTEM.subscribe(block.chainid, CRON_EMITTER, topic, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        else SYSTEM.unsubscribe(block.chainid, CRON_EMITTER, topic, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function _addChain(uint256 chainId, address executor, address poolManager) internal {
        if (chains[chainId].executor != address(0) || executor == address(0)) revert BadChain();
        chains[chainId] = Chain({executor: executor, poolManager: poolManager});
        chainList.push(chainId);
        SYSTEM.subscribe(chainId, executor, RULE_SAVED_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(chainId, executor, ACK_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(chainId, executor, BUDGET_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(chainId, executor, CHARGED_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function _key(uint256 chainId, uint256 id) internal pure returns (bytes32) {
        return keccak256(abi.encode(chainId, id));
    }

    function _key(uint256 chainId, bytes32 id) internal pure returns (bytes32) {
        return keccak256(abi.encode(chainId, id));
    }

    // ---------------------------------------------------------------- owner

    function addChain(uint256 chainId, address executor, address poolManager) external onlyOwner {
        _addChain(chainId, executor, poolManager);
    }

    function setGas(uint8 action, uint64 gas_) external onlyOwner {
        gasFor[action] = gas_;
    }

    function setTimeouts(uint64 ackTimeoutBlocks_, uint64 minGapBlocks_, uint8 maxAttempts_) external onlyOwner {
        ackTimeoutBlocks = ackTimeoutBlocks_;
        minGapBlocks = minGapBlocks_;
        maxAttempts = maxAttempts_;
    }

    /// @notice Which cron drives schedules (Cron100 for a demo window, Cron1000 by default).
    function setScheduleCron(uint256 topic) external onlyOwner {
        if (slowCronOn) _cron(scheduleCron, false);
        slowCronOn = false;
        scheduleCron = topic;
        _syncCron();
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
    }

    /// @notice Mainnet guard: list or de-list a pool. De-listing stops watching it at once (its rules stay
    ///         mirrored; listing it again takes effect when each rule is next saved or re-announced).
    function allowPool(uint256 chainId, bytes32 poolId, bool allowed) external onlyOwner {
        bytes32 pk = _key(chainId, poolId);
        allowedPool[pk] = allowed;
        if (allowed || !guardPools) return;
        bytes32[] storage list = _poolRules[pk];
        while (list.length != 0) {
            bytes32 rk = list[list.length - 1];
            Mirror storage m = _rules[rk];
            _list(rk, m, pk, _key(uint256(m.chainId), m.actionPool), false);
            emit PoolNotListed(chainId, poolId, m.ruleId);
        }
    }

    function setMinBudget(uint256 chainId, uint256 amount) external onlyOwner {
        minBudget[chainId] = amount;
    }

    /// @notice Clears a rule's attempts so it can be called again.
    function resetRule(uint256 chainId, uint256 ruleId) external onlyOwner {
        Mirror storage m = _rules[_key(chainId, ruleId)];
        m.attempts = 0;
        m.failures = 0;
    }

    /// @notice Settles any debt with the system contract from this contract's balance. Anyone may call it.
    function coverDebt() external {
        _coverDebt();
    }

    function withdraw(uint256 amount, address payable to) external onlyOwner {
        _pay(to, amount);
    }

    // ---------------------------------------------------------------- views

    function rule(uint256 chainId, uint256 ruleId) external view returns (Mirror memory) {
        return _rules[_key(chainId, ruleId)];
    }

    function poolRules(uint256 chainId, bytes32 poolId) external view returns (bytes32[] memory) {
        return _poolRules[_key(chainId, poolId)];
    }

    function inFlightRules() external view returns (bytes32[] memory) {
        return _inFlight;
    }

    function waitingRules() external view returns (bytes32[] memory) {
        return _waiting;
    }

    function scheduledRules() external view returns (bytes32[] memory) {
        return _scheduled;
    }

    function poolKey(uint256 chainId, bytes32 poolId) external pure returns (bytes32) {
        return _key(chainId, poolId);
    }
}
