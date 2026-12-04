// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {PositionInfo, PositionInfoLibrary} from "@uniswap/v4-periphery/src/libraries/PositionInfoLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {
    Kinds,
    Reasons,
    Rule,
    RuleView,
    RuleInput,
    ExecState,
    FeeCheck,
    Ctx,
    RuleSaved,
    Lineage,
    NextActivated,
    NotOwner,
    NotPositionOwner,
    BadRule,
    TooMany
} from "../Types.sol";

interface IPositionNft {
    function ownerOf(uint256 id) external view returns (address);
    function isApprovedForAll(address owner, address operator) external view returns (bool);
    function getApproved(uint256 id) external view returns (address);
    function subscribe(uint256 tokenId, address newSubscriber, bytes calldata data) external payable;
    function unsubscribe(uint256 tokenId) external payable;
    function subscriber(uint256 tokenId) external view returns (address);
}

/// @notice A rule stopped on its own (its position closed or changed hands, or its permission was removed).
event Stopped(uint256 indexed ruleId, uint8 reason);

/// @title The Executor's rule book (external library: runs in the Executor's storage by delegatecall)
/// @notice Creating, editing, deleting, renewing and carrying rules, and announcing every change as one
///         `RuleSaved` event with a sequence number.
library RuleBook {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for *;
    using PositionInfoLibrary for PositionInfo;

    uint16 internal constant MAX_SLIPPAGE_BPS = 5_000;
    uint16 internal constant DEFAULT_MAX_PER_DAY = 6;
    /// @notice The longest wait time a rule may ask for.
    uint32 internal constant MAX_WAIT = 1 days;
    uint32 internal constant MIN_INTERVAL = 60;
    uint256 internal constant MAX_BATCH = 16;
    uint256 internal constant MAX_PER_POSITION = 8;
    uint16 internal constant MAX_BRIDGE_FEE_BPS = 300; // a cross-chain Move's fee cap can't exceed 3%

    // ---------------------------------------------------------------- create and edit

    /// @notice Creates a batch of rules for `msg.sender`. `newTokenId` stands in for a position rule's tokenId 0
    ///         (`openWithRules`). A rule named as another's `nextIndex` starts waiting for it.
    function create(
        ExecState storage s,
        Ctx memory c,
        RuleInput[] calldata inputs,
        uint256 newTokenId,
        bytes32 arrivalPool,
        address owner
    ) public returns (uint256[] memory ids) {
        uint256 n = inputs.length;
        if (n == 0 || n > MAX_BATCH) revert TooMany();
        uint256 targeted;
        for (uint256 i; i < n; ++i) {
            uint256 t = inputs[i].nextIndex;
            if (t == 0) continue;
            // only forward, inside the batch, and each step waits for one predecessor: no cycles
            if (t <= i + 1 || t > n || (targeted >> (t - 1)) & 1 == 1) revert BadRule(20);
            targeted |= 1 << (t - 1);
        }
        uint256 first = s.nextRuleId;
        s.nextRuleId = first + n;
        ids = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            uint256 id = first + i;
            ids[i] = id;
            Rule storage r = s.rules[id];
            r.owner = owner;
            r.v.status = (targeted >> i) & 1 == 1
                ? Kinds.WAITING
                : (arrivalPool != bytes32(0) ? Kinds.ARRIVAL : Kinds.ACTIVE);
            r.v.next = inputs[i].nextIndex == 0 ? 0 : first + inputs[i].nextIndex - 1;
            _write(s, c, id, inputs[i], newTokenId, true, arrivalPool);
            s.byOwner[owner].push(id);
        }
    }

    /// @notice Edits a rule's trigger and settings (version + 1, so a request in flight for the old one skips).
    ///         Its position or order pool, token and trigger pool stay as created.
    function update(ExecState storage s, Ctx memory c, uint256 ruleId, RuleInput calldata input) external {
        Rule storage r = s.rules[ruleId];
        if (r.owner != msg.sender) revert NotOwner();
        if (_terminal(r.v.status)) revert BadRule(21);
        _write(s, c, ruleId, input, 0, false, bytes32(0));
    }

    function _write(
        ExecState storage s,
        Ctx memory c,
        uint256 id,
        RuleInput calldata x,
        uint256 newTokenId,
        bool isNew,
        bytes32 arrivalPool
    ) private {
        Rule storage r = s.rules[id];
        RuleView storage v = r.v;
        {
            bool fees = x.trigger == Kinds.FEES;
            if (
                x.trigger == 0 || (x.trigger > Kinds.LAST_TRIGGER && !fees) || x.action == 0
                    || x.action > Kinds.LAST_ACTION
            ) revert BadRule(1);
            // a fees check compares two pools of this chain; a ladder rung is an exit's share of what's left
            if (fees && (x.action != Kinds.MOVE || (x.destChainId != 0 && x.destChainId != block.chainid))) {
                revert BadRule(39);
            }
        }
        if (x.shareBps > 10_000 || (x.shareBps != 0 && x.action != Kinds.EXIT)) revert BadRule(40);
        if (x.slippageBps == 0 || x.slippageBps > MAX_SLIPPAGE_BPS) revert BadRule(2);
        if (x.maxDrift <= 0 || x.maxDrift > Kinds.MAX_TICK || x.buffer < 0 || x.buffer > Kinds.MAX_TICK) {
            revert BadRule(3);
        }
        if (_abs(x.below) > Kinds.MAX_TICK || _abs(x.above) > Kinds.MAX_TICK || _abs(x.trail) > Kinds.MAX_TICK) {
            revert BadRule(25);
        }
        if (x.wait > MAX_WAIT) revert BadRule(38);
        if (x.expiresAt != 0 && x.expiresAt <= block.timestamp) revert BadRule(4);
        if (x.action == Kinds.RERANGE && x.trigger != Kinds.OUT_OF_RANGE) revert BadRule(5);
        if (x.trigger == Kinds.EITHER && x.below >= x.above) revert BadRule(6);
        if (x.trigger == Kinds.TRAILING && x.trail == 0) revert BadRule(7);
        if (Kinds.needsInterval(x.trigger, x.action) && x.interval < MIN_INTERVAL) revert BadRule(8);

        if (x.action == Kinds.MOVE && x.trigger == Kinds.TRAILING) revert BadRule(26); // its spare tick is the target's
        PoolKey memory key = _subject(s, c, id, x, newTokenId, isNew, arrivalPool);
        if (x.action == Kinds.MOVE) _moveParams(s, c, v, x, key, isNew);
        if (!isNew && x.action != v.action) revert BadRule(15);

        bytes32 actionPool = PoolId.unwrap(key.toId());
        (uint160 sqrtP, int24 actionTick,,) = c.pm.getSlot0(PoolId.wrap(actionPool));
        if (sqrtP == 0) revert BadRule(16);
        if (s.poolKeys[actionPool].tickSpacing == 0) s.poolKeys[actionPool] = key;

        uint256 triggerChain = x.triggerChainId == 0 ? block.chainid : x.triggerChainId;
        bytes32 triggerPool = x.triggerPool == bytes32(0) ? actionPool : x.triggerPool;
        if (!isNew && (triggerChain != v.triggerChainId || triggerPool != v.triggerPool)) revert BadRule(17);
        if (x.trigger == Kinds.OUT_OF_RANGE && (triggerChain != block.chainid || triggerPool != actionPool)) {
            revert BadRule(18);
        }
        int24 ref;
        if (triggerChain == block.chainid) {
            ref = actionTick;
            if (triggerPool != actionPool) {
                uint160 tp;
                (tp, ref,,) = c.pm.getSlot0(PoolId.wrap(triggerPool));
                if (tp == 0) revert BadRule(19);
            }
        }

        v.version = v.version + 1;
        v.trigger = x.trigger;
        v.action = x.action;
        v.payout = x.payout;
        v.options = x.options;
        v.slippageBps = x.slippageBps;
        v.maxPerDay = x.maxPerDay == 0 ? DEFAULT_MAX_PER_DAY : x.maxPerDay;
        v.interval = x.interval;
        v.expiresAt = x.expiresAt;
        v.below = x.below;
        v.above = x.above;
        v.trail = x.trail;
        v.buffer = x.buffer == 0 ? key.tickSpacing : x.buffer;
        v.maxDrift = x.maxDrift;
        v.wait = x.wait;
        v.maxGasPrice = x.maxGasPrice;
        v.ref = ref; // a trail restarts from the price when it's saved
        v.triggerChainId = triggerChain;
        v.triggerPool = triggerPool;
        v.actionPool = actionPool;
        v.minFees = x.minFees;
        v.shareBps = x.shareBps;
        v.feeEdgeBps = x.feeEdgeBps;
        v.checkPool = _checkPool(s, c, x, key, triggerChain, triggerPool, actionPool);
        v.agreeTicks = x.agreeTicks;
        // a schedule's first run is one interval after it starts; lastAt is never reset by an edit
        if (isNew && Kinds.isTimed(x.trigger) && v.status == Kinds.ACTIVE) v.lastAt = uint48(block.timestamp);
        if (isNew && x.trigger == Kinds.FEES) _snapFees(s, c, id);
        emitRule(s, c, id);
    }

    /// @dev A fees Move's first check compares what both pools earned since it was saved.
    function _snapFees(ExecState storage s, Ctx memory c, uint256 id) private {
        RuleView storage v = s.rules[id].v;
        FeeCheck storage f = s.feeChecks[id];
        (f.here0, f.here1) = c.pm.getFeeGrowthGlobals(PoolId.wrap(v.actionPool));
        (f.there0, f.there1) = c.pm.getFeeGrowthGlobals(PoolId.wrap(v.targetPool));
        f.at = uint48(block.timestamp);
    }

    /// @dev A second pool that must agree before acting: the same two tokens on this chain (so the same currency
    ///      order: its ticks mean the same price at any spacing), confirming the position's or order's own pool,
    ///      read live by the Executor. Another chain's pool can't be read live, so it can't be a second opinion.
    function _checkPool(
        ExecState storage s,
        Ctx memory c,
        RuleInput calldata x,
        PoolKey memory key,
        uint256 triggerChain,
        bytes32 triggerPool,
        bytes32 actionPool
    ) private returns (bytes32 id) {
        if (x.checkKey.tickSpacing == 0) return bytes32(0);
        id = PoolId.unwrap(x.checkKey.toId());
        if (
            triggerChain != block.chainid || triggerPool != actionPool || id == actionPool
                || Currency.unwrap(x.checkKey.currency0) != Currency.unwrap(key.currency0)
                || Currency.unwrap(x.checkKey.currency1) != Currency.unwrap(key.currency1) || x.agreeTicks <= 0
                || x.agreeTicks > Kinds.MAX_TICK
        ) revert BadRule(41);
        (uint160 sp,,,) = c.pm.getSlot0(PoolId.wrap(id));
        if (sp == 0) revert BadRule(16);
        if (s.poolKeys[id].tickSpacing == 0) s.poolKeys[id] = x.checkKey;
    }

    /// @dev What the rule acts on: a position (its owner checked, or still to arrive from another chain), or the
    ///      wallet's tokens in a pool (token orders, Rebalance).
    function _subject(
        ExecState storage s,
        Ctx memory c,
        uint256 id,
        RuleInput calldata x,
        uint256 newTokenId,
        bool isNew,
        bytes32 arrivalPool
    ) private returns (PoolKey memory key) {
        Rule storage r = s.rules[id];
        RuleView storage v = r.v;
        if (Kinds.isPositionAction(x.action)) {
            if (!isNew) {
                if (x.tokenId != 0 && x.tokenId != v.tokenId) revert BadRule(10);
                return s.poolKeys[v.actionPool];
            }
            if (arrivalPool != bytes32(0)) return s.poolKeys[arrivalPool]; // the position comes with the move
            uint256 tokenId = x.tokenId == 0 ? newTokenId : x.tokenId;
            if (tokenId == 0) revert BadRule(9);
            if (IPositionNft(address(c.posm)).ownerOf(tokenId) != r.owner) revert NotPositionOwner();
            PositionInfo info;
            (key, info) = c.posm.getPoolAndPositionInfo(tokenId);
            v.tokenId = tokenId;
            v.lower = info.tickLower();
            v.upper = info.tickUpper();
            uint256[] storage list = s.byPosition[tokenId];
            if (list.length >= MAX_PER_POSITION) revert TooMany();
            list.push(id);
            // hear about the position closing or changing hands at once (fails quietly if it has a subscriber)
            try IPositionNft(address(c.posm)).subscribe(tokenId, address(this), "") {} catch {}
            return key;
        }
        key = x.orderPool;
        if (x.trigger == Kinds.OUT_OF_RANGE) revert BadRule(12);
        if (!isNew && PoolId.unwrap(key.toId()) != v.actionPool) revert BadRule(13);
        address t0 = Currency.unwrap(key.currency0);
        if (x.action == Kinds.REBALANCE) {
            // the wallet's two tokens (ERC20: native ETH isn't a wallet token here; WETH is)
            if (t0 == address(0) || x.targetBps > 10_000 || x.driftBps == 0 || x.driftBps >= 10_000) {
                revert BadRule(32);
            }
            v.targetBps = x.targetBps;
            v.driftBps = x.driftBps;
            v.amount = x.amount == 0 ? type(uint128).max : x.amount; // currency0's cap
            v.limit = x.limit == 0 ? type(uint128).max : x.limit; // currency1's cap
            if (v.spent > v.amount || v.spent1 > v.limit) revert BadRule(14); // an edit can't cap below what it sold
            return key;
        }
        if (x.tokenIn == address(0) || (x.tokenIn != t0 && x.tokenIn != Currency.unwrap(key.currency1))) {
            revert BadRule(11);
        }
        if (!isNew && x.tokenIn != v.tokenIn) revert BadRule(13);
        v.tokenIn = x.tokenIn;
        v.amount = x.amount;
        v.limit = x.limit == 0 ? type(uint128).max : x.limit;
        if (v.spent >= v.limit) revert BadRule(14);
    }

    /// @dev A Move's destination: another pool of the same two tokens on this chain, or (cross-chain) a pool on a
    ///      chain with a bridge route and a peer Executor, paid in one of the position's tokens.
    function _moveParams(
        ExecState storage s,
        Ctx memory c,
        RuleView storage v,
        RuleInput calldata x,
        PoolKey memory key,
        bool isNew
    ) private {
        uint256 dest = x.destChainId == 0 ? block.chainid : x.destChainId;
        bytes32 target = PoolId.unwrap(x.orderPool.toId());
        if (!isNew && (dest != v.destChainId || target != v.targetPool || x.moveId != v.moveId)) revert BadRule(27);
        if (dest == block.chainid) {
            if (
                Currency.unwrap(x.orderPool.currency0) != Currency.unwrap(key.currency0)
                    || Currency.unwrap(x.orderPool.currency1) != Currency.unwrap(key.currency1)
                    || target == PoolId.unwrap(key.toId())
            ) revert BadRule(28);
            (uint160 sp,,,) = c.pm.getSlot0(PoolId.wrap(target));
            if (sp == 0) revert BadRule(16);
            if (s.poolKeys[target].tickSpacing == 0) s.poolKeys[target] = x.orderPool;
        } else {
            address t = x.tokenIn;
            if (t == address(0) || (t != Currency.unwrap(key.currency0) && t != Currency.unwrap(key.currency1))) {
                revert BadRule(11);
            }
            if (s.routes[dest][t].outToken == address(0) || s.peers[dest] == address(0)) revert BadRule(29);
            if (x.maxFeeBps == 0 || x.maxFeeBps > MAX_BRIDGE_FEE_BPS) revert BadRule(30);
            if (x.moveId == bytes32(0)) revert BadRule(31);
            v.tokenIn = t;
            v.moveId = x.moveId;
            v.maxFeeBps = x.maxFeeBps;
        }
        v.destChainId = dest;
        v.targetPool = target;
    }

    /// @notice A cross-chain Move arrived and opened `newTokenId`: its waiting rules become active on it, once.
    function bindArrival(
        ExecState storage s,
        Ctx memory c,
        uint256[] memory ids,
        uint256 newTokenId,
        int24 lower,
        int24 upper
    ) external {
        for (uint256 i; i < ids.length; ++i) {
            RuleView storage v = s.rules[ids[i]].v;
            if (v.status != Kinds.ARRIVAL) continue;
            v.status = Kinds.ACTIVE;
            ++v.version;
            if (Kinds.isPositionAction(v.action)) {
                v.tokenId = newTokenId;
                v.lower = lower;
                v.upper = upper;
                s.byPosition[newTokenId].push(ids[i]);
            }
            if (v.triggerChainId == block.chainid) (, v.ref,,) = c.pm.getSlot0(PoolId.wrap(v.triggerPool));
            if (Kinds.isTimed(v.trigger)) v.lastAt = uint48(block.timestamp);
            emitRule(s, c, ids[i]);
        }
    }

    // ---------------------------------------------------------------- status changes

    function setActive(ExecState storage s, Ctx memory c, uint256 ruleId, bool active) external {
        Rule storage r = s.rules[ruleId];
        if (r.owner != msg.sender) revert NotOwner();
        uint8 st = r.v.status;
        if (st != Kinds.ACTIVE && st != Kinds.PAUSED) revert BadRule(22);
        r.v.status = active ? Kinds.ACTIVE : Kinds.PAUSED;
        ++r.v.version;
        emitRule(s, c, ruleId);
    }

    /// @notice Deletes rules, and any step still waiting on a deleted one.
    function remove(ExecState storage s, Ctx memory c, uint256[] calldata ids) external {
        for (uint256 i; i < ids.length; ++i) {
            uint256 id = ids[i];
            Rule storage r = s.rules[id];
            if (r.owner != msg.sender) revert NotOwner();
            uint256 tokenId = Kinds.isPositionAction(r.v.action) ? r.v.tokenId : 0;
            while (id != 0 && !_terminal(s.rules[id].v.status)) {
                _delete(s, c, id);
                uint256 next = s.rules[id].v.next;
                id = next != 0 && s.rules[next].v.status == Kinds.WAITING ? next : 0;
            }
            if (tokenId != 0) _release(s, c, tokenId);
        }
    }

    /// @dev Lets go of a position's notifications once none of its rules is live, so the owner's own changes to it
    ///      stop calling into this contract for nothing. Only our own subscription; never reverts.
    function _release(ExecState storage s, Ctx memory c, uint256 tokenId) private {
        uint256[] storage list = s.byPosition[tokenId];
        for (uint256 i; i < list.length; ++i) {
            if (!_terminal(s.rules[list[i]].v.status)) return;
        }
        IPositionNft nft = IPositionNft(address(c.posm));
        try nft.subscriber(tokenId) returns (address sub) {
            if (sub == address(this)) try nft.unsubscribe(tokenId) {} catch {}
        } catch {}
    }

    /// @notice Starts stopped, auto-paused or expiring rules again (version + 1 also clears the Watcher's
    ///         failure count), after checking the position is still the owner's and allowed.
    function renew(ExecState storage s, Ctx memory c, uint256[] calldata ids, uint48 expiresAt) external {
        if (expiresAt != 0 && expiresAt <= block.timestamp) revert BadRule(4);
        for (uint256 i; i < ids.length; ++i) {
            Rule storage r = s.rules[ids[i]];
            if (r.owner != msg.sender) revert NotOwner();
            uint8 st = r.v.status;
            if (st != Kinds.ACTIVE && st != Kinds.PAUSED && st != Kinds.STOPPED) revert BadRule(23);
            if (Kinds.isPositionAction(r.v.action)) {
                IPositionNft nft = IPositionNft(address(c.posm));
                uint256 tokenId = r.v.tokenId;
                if (nft.ownerOf(tokenId) != msg.sender) revert NotPositionOwner();
                if (!nft.isApprovedForAll(msg.sender, address(this)) && nft.getApproved(tokenId) != address(this)) {
                    revert NotPositionOwner();
                }
            }
            r.v.status = Kinds.ACTIVE;
            r.v.expiresAt = expiresAt;
            ++r.v.version;
            emitRule(s, c, ids[i]);
        }
    }

    /// @notice Moves expiries only: the same version and status, so an action in flight isn't skipped as "rule
    ///         changed" and a paused rule stays paused. One `RuleSaved` each, so the Watcher's mirror updates.
    function renewExpiry(ExecState storage s, Ctx memory c, uint256[] calldata ids, uint48 expiresAt) external {
        if (expiresAt != 0 && expiresAt <= block.timestamp) revert BadRule(4);
        for (uint256 i; i < ids.length; ++i) {
            Rule storage r = s.rules[ids[i]];
            if (r.owner != msg.sender) revert NotOwner();
            if (_terminal(r.v.status)) revert BadRule(23);
            r.v.expiresAt = expiresAt;
            emitRule(s, c, ids[i]);
        }
    }

    /// @notice Deletes every rule of `msg.sender` (leaving: the Executor then pays out the budget), and lets go of
    ///         the position notifications this contract holds on their positions.
    function removeAll(ExecState storage s, Ctx memory c) external {
        uint256[] storage list = s.byOwner[msg.sender];
        for (uint256 i; i < list.length; ++i) {
            RuleView storage v = s.rules[list[i]].v;
            if (_terminal(v.status)) continue;
            uint256 tokenId = v.tokenId;
            bool position = Kinds.isPositionAction(v.action) && tokenId != 0;
            _delete(s, c, list[i]);
            if (position) _release(s, c, tokenId); // once its last rule goes
        }
        delete s.byOwner[msg.sender];
    }

    /// @notice Stops the live rules on a position: all of them (it closed), or only those whose owner no longer
    ///         holds it (it changed hands). Skips the rule that is acting (`except`).
    function stopPosition(ExecState storage s, Ctx memory c, uint256 tokenId, uint8 reason, bool onlyFormer, uint256 except)
        public
    {
        uint256[] storage list = s.byPosition[tokenId];
        address holder;
        if (onlyFormer) {
            try IPositionNft(address(c.posm)).ownerOf(tokenId) returns (address h) {
                holder = h;
            } catch {}
        }
        for (uint256 i; i < list.length; ++i) {
            uint256 id = list[i];
            Rule storage r = s.rules[id];
            if (id == except || _terminal(r.v.status) || (onlyFormer && r.owner == holder)) continue;
            _end(s, c, id, Kinds.STOPPED);
            emit Stopped(id, reason);
        }
        if (!onlyFormer) delete s.byPosition[tokenId];
    }

    /// @notice A one-shot rule is done: complete it, stop the others on a closed position, start its next step.
    function complete(ExecState storage s, Ctx memory c, uint256 ruleId, bool positionClosed) external {
        Rule storage r = s.rules[ruleId];
        if (positionClosed) stopPosition(s, c, r.v.tokenId, Reasons.POSITION_CLOSED, false, ruleId);
        _end(s, c, ruleId, Kinds.COMPLETED);
        activateNext(s, c, ruleId);
    }

    /// @notice Starts a chained step once: only from waiting, and only forward (next > id at creation).
    function activateNext(ExecState storage s, Ctx memory c, uint256 ruleId) public {
        uint256 next = s.rules[ruleId].v.next;
        if (next == 0) return;
        RuleView storage n = s.rules[next].v;
        if (n.status != Kinds.WAITING) return;
        n.status = Kinds.ACTIVE;
        ++n.version;
        if (Kinds.isTimed(n.trigger)) n.lastAt = uint48(block.timestamp);
        emitRule(s, c, next);
        emit NextActivated(ruleId, next);
    }

    /// @notice Moves every live rule on `oldTokenId` to the position that replaced it (re-range lineage). With
    ///         `newPool` set (a Move), the rules' action pool changes too, and their trigger pool where it was the
    ///         old pool; their version goes up so a callback in flight for the old pool skips.
    function carry(
        ExecState storage s,
        Ctx memory c,
        uint256 oldTokenId,
        uint256 newTokenId,
        int24 lower,
        int24 upper,
        bytes32 newPool
    ) public {
        uint256[] storage from = s.byPosition[oldTokenId];
        uint256[] storage to = s.byPosition[newTokenId];
        for (uint256 i; i < from.length; ++i) {
            uint256 id = from[i];
            RuleView storage v = s.rules[id].v;
            if (_terminal(v.status)) continue;
            v.tokenId = newTokenId;
            v.lower = lower;
            v.upper = upper;
            if (newPool != bytes32(0) && v.actionPool != newPool) {
                if (v.triggerPool == v.actionPool && v.triggerChainId == block.chainid) {
                    v.triggerPool = newPool;
                    (, v.ref,,) = c.pm.getSlot0(PoolId.wrap(newPool));
                }
                // a second opinion from the pool it moved to would be its own: the pool it left gives it instead
                if (v.checkPool == newPool) v.checkPool = v.actionPool;
                v.actionPool = newPool;
                ++v.version;
            }
            to.push(id);
            emit Lineage(id, oldTokenId, newTokenId);
            emitRule(s, c, id);
        }
        delete s.byPosition[oldTokenId];
        try IPositionNft(address(c.posm)).subscribe(newTokenId, address(this), "") {} catch {}
    }

    /// @notice Carries `msg.sender`'s rules from a position to one in the same pool that replaced it elsewhere
    ///         (for example a range moved in another app).
    function moveRules(ExecState storage s, Ctx memory c, uint256 fromTokenId, uint256 toTokenId) external {
        if (IPositionNft(address(c.posm)).ownerOf(toTokenId) != msg.sender) revert NotPositionOwner();
        (PoolKey memory key, PositionInfo info) = c.posm.getPoolAndPositionInfo(toTokenId);
        bytes32 pool = PoolId.unwrap(key.toId());
        uint256[] storage list = s.byPosition[fromTokenId];
        for (uint256 i; i < list.length; ++i) {
            Rule storage r = s.rules[list[i]];
            if (r.owner != msg.sender || r.v.actionPool != pool) revert BadRule(24);
        }
        carry(s, c, fromTokenId, toTokenId, info.tickLower(), info.tickUpper(), bytes32(0));
    }

    // ---------------------------------------------------------------- announcing

    /// @notice Emits the rule as it stands, with the live ticks of its action pool and (on this chain) its
    ///         trigger pool. Never reads the position, so it works after a burn.
    function emitRule(ExecState storage s, Ctx memory c, uint256 ruleId) public {
        Rule storage r = s.rules[ruleId];
        RuleView memory v = r.v;
        (, v.actionTick,,) = c.pm.getSlot0(PoolId.wrap(v.actionPool));
        if (v.triggerChainId == block.chainid) {
            v.triggerTick = v.actionTick;
            if (v.triggerPool != v.actionPool) (, v.triggerTick,,) = c.pm.getSlot0(PoolId.wrap(v.triggerPool));
        }
        if (v.action == Kinds.MOVE && v.destChainId == block.chainid) {
            (, v.targetTick,,) = c.pm.getSlot0(PoolId.wrap(v.targetPool));
        }
        uint64 seq = ++s.seq;
        emit RuleSaved(ruleId, r.owner, v.triggerPool, seq, v);
    }

    function reannounce(ExecState storage s, Ctx memory c, uint256[] calldata ids) external {
        for (uint256 i; i < ids.length; ++i) {
            if (s.rules[ids[i]].owner != address(0)) emitRule(s, c, ids[i]);
        }
    }

    function _end(ExecState storage s, Ctx memory c, uint256 id, uint8 status) private {
        RuleView storage v = s.rules[id].v;
        v.status = status;
        ++v.version;
        emitRule(s, c, id);
    }

    /// @dev Deleting frees the rule's place on its position.
    function _delete(ExecState storage s, Ctx memory c, uint256 id) private {
        RuleView storage v = s.rules[id].v;
        if (v.action != Kinds.SWAP) {
            uint256[] storage list = s.byPosition[v.tokenId];
            for (uint256 i; i < list.length; ++i) {
                if (list[i] == id) {
                    list[i] = list[list.length - 1];
                    list.pop();
                    break;
                }
            }
        }
        _end(s, c, id, Kinds.DELETED);
    }

    function _abs(int24 v) private pure returns (int24) {
        return v < 0 ? -v : v;
    }

    function _terminal(uint8 status) private pure returns (bool) {
        return status == Kinds.COMPLETED || status == Kinds.DELETED || status == Kinds.STOPPED || status == 0;
    }
}
