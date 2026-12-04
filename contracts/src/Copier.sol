// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AbstractReactive} from "@reactive/src/base/AbstractReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {Kinds, BudgetChanged, Charged} from "./Types.sol";
import {FollowView, FollowSaved, CopyDone} from "./CopyTypes.sol";

/// @title Tsuneni Copier
/// @notice The reactive contract that watches the wallets people follow. It mirrors every follow from the
///         CopyExecutors on each action chain, and while a wallet has a live follow it watches that wallet's
///         positions (the PositionManager's mints to it, and positions leaving it) and its token legs (USDC and WETH
///         sent to or taken from the PoolManager or the Universal Router). A mint or a close, or one transaction's
///         pair of legs (one token out, another in), becomes one callback per follow, to the follow's CopyExecutor,
///         which re-checks everything on-chain. It is separate from the Watcher on purpose: what a stranger can make
///         a followed wallet emit can spend this contract's fuel, never the fuel that runs stop-losses.
/// @dev Every reaction is bounded whatever the number of followers: at most 4 callbacks and 16 followers visited;
///      the rest of an event waits in a queue as one entry with a cursor, and goes out as copies come back.
contract Copier is AbstractReactive {
    // ---------------------------------------------------------------- event topics

    /// @dev ERC-20 and ERC-721 `Transfer(address indexed from, address indexed to, uint256 value_or_id)`.
    uint256 internal constant TRANSFER_TOPIC = uint256(keccak256("Transfer(address,address,uint256)"));
    uint256 internal immutable FOLLOW_TOPIC = uint256(FollowSaved.selector);
    uint256 internal immutable DONE_TOPIC = uint256(CopyDone.selector);
    uint256 internal immutable BUDGET_TOPIC = uint256(BudgetChanged.selector);
    uint256 internal immutable CHARGED_TOPIC = uint256(Charged.selector);
    address internal constant CRON_EMITTER = 0x0000000000000000000000000000000000fffFfF;
    /// @dev Cron1000 (about every 14 min on Lasna): lifts yesterday's caps and drains a stuck queue, only while
    ///      there is one of either.
    uint256 internal constant CRON1000_TOPIC = 0xe20b31294d84c3661ddc8f423abb9c70310d0cf172aa2714ead78029b325e3f4;

    uint256 public constant MAX_SENDS_PER_REACTION = 4;
    uint256 public constant MAX_VISITS_PER_REACTION = 16;
    uint256 public constant MAX_FOLLOWERS = 64; // per leader, chain and kind
    /// @notice A queued event older than this is dropped: a copy that late is no longer the leader's trade.
    uint256 public constant MAX_QUEUE_AGE = 20 minutes;
    /// @notice Leaders a cron tick watches again after their capped day (each is up to 10 subscriptions).
    uint256 public constant MAX_LIFTS_PER_TICK = 4;
    /// @notice Follows a budget top-up lists in one reaction (the rest on the slow cron). A follow's first listing
    ///      under a new leader writes its list and up to 8 subscriptions: about 235k gas, measured.
    uint256 public constant MAX_RELISTS_PER_REACTION = 2;
    /// @notice Waiting follows a cron tick lists, on a tick with no cap to lift and no queue to drain.
    uint256 public constant MAX_RELISTS_PER_TICK = 2;

    // ---------------------------------------------------------------- settings

    struct Chain {
        address copyExecutor;
        address posm; // the PositionManager: a leader's positions
        address poolManager; // and the Universal Router: where a leader's swap legs go and come from
        address router;
        address usdc;
        address weth;
    }

    address public owner;
    bool public paused;
    /// @notice Reactions a leader may cost in a day before it is unwatched until the next (a frantic or spammed wallet).
    uint16 public dailyCap = 60;
    /// @notice Reactions all leaders together may cost in a day. Past it, each leader whose event arrives is unwatched
    ///         until the next day: spam spread over many wallets still has a ceiling.
    uint32 public dailyTotal = 1_000;
    /// @notice Below this balance (lREACT) the Copier sends nothing and says so; the Watcher's rules are untouched.
    uint256 public fuelFloor = 0.5 ether;
    mapping(uint256 => Chain) public chains;
    uint256[] public chainList;
    /// @notice Callback gas per copy kind (index = action).
    uint64[10] public gasFor;
    /// @notice The least gas budget worth calling a follower for, per chain.
    mapping(uint256 => uint256) public minBudget;

    // ---------------------------------------------------------------- the mirror

    struct Mirror {
        address owner;
        uint32 version;
        uint8 action;
        uint8 status;
        bool listed; // on its leader's list
        bool waiting; // live, but its follower's budget was short when it would have been listed
        uint48 expiresAt;
        address leader;
        uint64 chainId; // where the copy lands (its CopyExecutor's chain)
        uint64 sourceChainId; // where the leader trades
        uint64 seq;
        uint64 listedAt; // the listing count when it was last listed: an event started before it never reaches it
        uint256 followId;
    }

    /// @dev One transaction's legs so far: one token out, another in, is a swap.
    struct Legs {
        uint256 txHash;
        address outToken;
        bool done; // sent, or ambiguous: the rest of this transaction is ignored
        address inToken;
        uint256 outAmount;
        uint256 inAmount;
    }

    struct Leader {
        address who;
        uint64 chainId;
        bool lpOn; // a mint to it is heard (off while capped)
        bool swapsOn;
        bool capped;
        bool closeOn; // a position leaving it is heard (kept while capped: only the leader can send one)
        uint32 day;
        uint32 count; // reactions today
        uint32 closeDay;
        uint32 closes; // its closes today: counted apart, since only the leader can make one
        Legs legs;
    }

    /// @dev A leader's event on its way to its followers: the followers at indices [0, cursor) of its list are
    ///      still to visit (walked from the end, so a follow added later never gets an earlier event).
    struct Fan {
        bytes32 lk;
        bytes32 eventKey;
        uint64 chainId; // the leader's chain
        uint8 action;
        bool closing; // positions: the leader's position left its wallet
        uint8 soldIndex; // swaps: 0 = sold USDC, 1 = sold WETH
        uint32 cursor;
        uint48 at;
        uint64 born; // the listing count when it started: a follow listed later never gets it
        uint256 a; // positions: the leader's tokenId; swaps: the amount sold
        uint256 b; // swaps: the amount bought
    }

    mapping(bytes32 => Mirror) internal _follows; // key: (chainId, followId)
    mapping(bytes32 => Leader) public leaders; // key: (sourceChainId, leader)
    mapping(bytes32 => bytes32[]) internal _followers; // key: (leader key, action)
    mapping(bytes32 => uint256) internal _followerIndex; // 1-based
    mapping(bytes32 => uint256) public budgets; // key: (chainId, owner)
    bytes32[] internal _capped; // in the order they were capped: a cron tick lifts from `cappedHead`
    uint256 public cappedHead;
    uint32 public totalDay;
    uint32 public totalCount; // leader reactions today, all leaders
    mapping(bytes32 => bytes32[]) internal _waiting; // key: (chainId, owner): follows to list once the budget allows
    mapping(bytes32 => uint64) internal _ownerChain; // key: (chainId, owner): its chain, for the cron's relisting
    bytes32[] internal _relist; // owners with more waiting follows than one reaction lists: the cron lists the rest
    mapping(bytes32 => bool) internal _relistQueued;
    uint256 public relistHead;
    uint64 internal _listings; // every listing so far, in order
    Fan[] internal _queue;
    uint256 public queueHead;
    bool public cronOn;

    event FollowMirrored(uint256 indexed chainId, uint256 indexed followId, uint32 version, uint8 status, bool listed);
    event LeaderWatched(uint256 indexed chainId, address indexed leader, bool positions, bool swaps);
    /// @notice A leader went over today's reactions: unwatched until the next UTC day.
    event LeaderCapped(uint256 indexed chainId, address indexed leader, uint32 day);
    event CopySent(uint256 indexed chainId, uint256 indexed followId, bytes32 indexed eventKey, uint8 action);
    /// @notice More followers than one reaction may call: the rest go out as earlier copies come back.
    event CopyQueued(uint256 indexed chainId, address indexed leader, bytes32 indexed eventKey, uint256 left);
    /// @notice A queued event too old to copy: its remaining followers were not called.
    event QueueDropped(uint256 indexed chainId, bytes32 indexed eventKey, uint256 left);
    /// @notice A follow wasn't called: its follower's gas budget is below a copy's cost.
    event CopyHeld(uint256 indexed chainId, uint256 indexed followId, bytes32 indexed eventKey, uint8 reason);
    /// @notice One transaction moved the leader's tokens in a way that isn't one swap (an add, a remove, several hops).
    event Ambiguous(uint256 indexed chainId, address indexed leader, uint256 txHash);
    event FuelLow(uint256 balance);

    error NotOwner();
    error BadChain();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(uint256[] memory chainIds_, Chain[] memory chains_) payable {
        owner = msg.sender;
        // the proxy charges the gas used, not the limit: these leave room for a mint plus its protection rule
        gasFor[Kinds.COPY_LP] = 1_600_000;
        gasFor[Kinds.COPY_SWAP] = 1_100_000; // pull, swap, send, then the protection order
        for (uint256 i; i < chainIds_.length; ++i) {
            _addChain(chainIds_[i], chains_[i]);
        }
    }

    // ---------------------------------------------------------------- react

    function react(LogRecord calldata log) external onlySystem {
        Chain storage ch = chains[log.chainId];
        address from = log.contractAddress;
        if (from == CRON_EMITTER) {
            if (log.topic0 == CRON1000_TOPIC) _onTick();
        } else if (ch.copyExecutor != address(0) && from == ch.copyExecutor) {
            if (log.topic0 == FOLLOW_TOPIC) _onFollow(log);
            else if (log.topic0 == DONE_TOPIC) _drain();
            else if (log.topic0 == BUDGET_TOPIC) _onBudget(log.chainId, log.topic1, _word(log.data, 0));
            else if (log.topic0 == CHARGED_TOPIC) _onBudget(log.chainId, log.topic1, _word(log.data, 2));
        } else if (log.topic0 == TRANSFER_TOPIC) {
            if (from == ch.posm) _onPosition(log);
            else if (from == ch.usdc || from == ch.weth) _onLeg(log, ch);
        }
    }

    // ---------------------------------------------------------------- follows

    function _onFollow(LogRecord calldata log) internal {
        uint256 chainId = log.chainId;
        (uint64 seq, FollowView memory v) = abi.decode(log.data, (uint64, FollowView));
        bytes32 fk = _key(chainId, log.topic1);
        Mirror storage m = _follows[fk];
        if (m.seq != 0 && seq <= m.seq) return; // a late event: a newer state is already mirrored
        if (m.owner == address(0)) {
            m.owner = address(uint160(log.topic2));
            m.leader = v.leader;
            m.action = v.action;
            m.chainId = uint64(chainId);
            m.sourceChainId = v.sourceChainId;
            m.followId = log.topic1;
        }
        m.seq = seq;
        m.version = v.version;
        m.status = v.status;
        m.expiresAt = v.expiresAt;
        bool want = _want(m);
        if (!want) m.waiting = false; // ended or expired: a top-up no longer lists it
        _list(fk, m, want);
        emit FollowMirrored(chainId, m.followId, v.version, v.status, m.listed);
    }

    function _live(Mirror storage m) internal view returns (bool) {
        return m.status == Kinds.ACTIVE && (m.expiresAt == 0 || m.expiresAt > block.timestamp);
    }

    /// @dev Whether a follow belongs on its leader's list. A position follow stays on it while paused or expired, until
    ///      it is ended: its open copies must still hear the leader close (the copy is only sent a close then).
    function _want(Mirror storage m) internal view returns (bool) {
        if (m.action == Kinds.COPY_LP) return m.status == Kinds.ACTIVE || m.status == Kinds.PAUSED;
        return _live(m);
    }

    /// @dev A follower's budget changed: remember it, and list their follows that waited for it (a few now, the
    ///      rest on the slow cron).
    function _onBudget(uint256 chainId, uint256 who, uint256 balance) internal {
        bytes32 ok = _key(chainId, who);
        budgets[ok] = balance;
        if (balance < minBudget[chainId]) return;
        _relistSome(ok, MAX_RELISTS_PER_REACTION);
        if (_waiting[ok].length != 0 && !_relistQueued[ok]) {
            _relistQueued[ok] = true;
            _ownerChain[ok] = uint64(chainId);
            _relist.push(ok);
            _syncCron();
        }
    }

    /// @dev Lists up to `n` of an owner's waiting follows; returns what is left of `n`.
    function _relistSome(bytes32 ok, uint256 n) internal returns (uint256) {
        bytes32[] storage w = _waiting[ok];
        for (; w.length != 0 && n != 0; --n) {
            bytes32 fk = w[w.length - 1];
            w.pop();
            Mirror storage m = _follows[fk];
            if (!m.waiting) continue; // ended since, or listed another way
            m.waiting = false;
            _list(fk, m, _want(m));
            emit FollowMirrored(m.chainId, m.followId, m.version, m.status, m.listed);
        }
        return n;
    }

    function _wait(bytes32 ok, bytes32 fk, Mirror storage m) internal {
        if (m.waiting) return;
        m.waiting = true;
        _waiting[ok].push(fk);
    }

    /// @dev Puts a follow on its leader's list or takes it off, and watches the leader while any follow needs it.
    ///      A follow is first listed only with a budget that covers a copy: a wallet is never watched (and its
    ///      events never paid for) for followers who can't be called.
    function _list(bytes32 fk, Mirror storage m, bool want) internal {
        if (want == m.listed) return;
        if (chains[m.sourceChainId].posm == address(0)) return; // a chain this Copier doesn't watch: never listed
        bytes32 lk = _key(m.sourceChainId, uint256(uint160(m.leader)));
        bytes32[] storage list = _followers[_listKey(lk, m.action)];
        if (want) {
            if (list.length >= MAX_FOLLOWERS) return; // stays unlisted: the app shows the leader as full
            bytes32 ok = _key(m.chainId, uint256(uint160(m.owner)));
            if (budgets[ok] < minBudget[m.chainId]) return _wait(ok, fk, m);
            m.waiting = false;
            m.listedAt = ++_listings;
            list.push(fk);
            _followerIndex[fk] = list.length;
        } else {
            uint256 i = _followerIndex[fk] - 1;
            bytes32 last = list[list.length - 1];
            list[i] = last;
            _followerIndex[last] = i + 1;
            list.pop();
            _followerIndex[fk] = 0;
        }
        m.listed = want;
        Leader storage l = leaders[lk];
        if (l.who == address(0)) (l.who, l.chainId) = (m.leader, m.sourceChainId);
        _watch(lk, l);
    }

    /// @dev Subscribes to what a leader does, only as far as its follows need: positions (2 subscriptions) and
    ///      swaps (USDC and WETH, to and from the PoolManager and the Universal Router: 8). A capped leader is
    ///      still heard closing a position: a stranger can flood a wallet with mints and token legs, never move a
    ///      position out of it, so a copy never outlives the leader's because someone capped it.
    function _watch(bytes32 lk, Leader storage l) internal {
        bool lp = _followers[_listKey(lk, Kinds.COPY_LP)].length != 0;
        bool swaps = _followers[_listKey(lk, Kinds.COPY_SWAP)].length != 0;
        _watchAs(l, lp && !l.capped, lp, swaps && !l.capped);
    }

    function _watchAs(Leader storage l, bool mints, bool closes, bool swaps) internal {
        uint256 chainId = l.chainId;
        Chain storage ch = chains[chainId];
        uint256 who = uint256(uint160(l.who));
        bool changed;
        if (mints != l.lpOn) {
            l.lpOn = mints;
            changed = true;
            _sub(chainId, ch.posm, 0, who, mints); // a mint to it
        }
        if (closes != l.closeOn) {
            l.closeOn = closes;
            changed = true;
            _sub(chainId, ch.posm, who, REACTIVE_IGNORE, closes); // it burns the position or gives it away: it's out
        }
        if (swaps != l.swapsOn) {
            l.swapsOn = swaps;
            changed = true;
            uint256 pm = uint256(uint160(ch.poolManager));
            uint256 router = uint256(uint160(ch.router));
            address[2] memory tokens = [ch.usdc, ch.weth];
            for (uint256 i; i < 2; ++i) {
                _sub(chainId, tokens[i], who, pm, swaps);
                _sub(chainId, tokens[i], pm, who, swaps);
                _sub(chainId, tokens[i], who, router, swaps);
                _sub(chainId, tokens[i], router, who, swaps);
            }
        }
        if (changed) emit LeaderWatched(chainId, l.who, mints, swaps);
    }

    function _sub(uint256 chainId, address target, uint256 from, uint256 to, bool on) internal {
        if (on) SYSTEM.subscribe(chainId, target, TRANSFER_TOPIC, from, to, REACTIVE_IGNORE);
        else SYSTEM.unsubscribe(chainId, target, TRANSFER_TOPIC, from, to, REACTIVE_IGNORE);
    }

    // ---------------------------------------------------------------- what a leader did

    /// @dev A position minted to a leader, or one leaving it (burned or sent away).
    function _onPosition(LogRecord calldata log) internal {
        bool closing = log.topic1 != 0;
        uint256 who = closing ? log.topic1 : log.topic2;
        bytes32 lk = _key(log.chainId, who);
        // only the leader can move its position out, so a close passes the caps a stranger can fill (the leader's
        // reactions, the day's total) and a pause, bounded by its own count: copies close with the leader whatever
        // a stranger sent it
        if (closing ? !_countClose(lk) : !_count(lk)) return;
        _start(
            Fan({
                lk: lk,
                eventKey: _eventKey(log),
                chainId: uint64(log.chainId),
                action: Kinds.COPY_LP,
                closing: closing,
                soldIndex: 0,
                cursor: 0,
                at: uint48(block.timestamp),
                born: _listings,
                a: log.topic3,
                b: 0
            })
        );
    }

    /// @dev One token leg of a leader's: out to the PoolManager or the router, or in from either. The first two
    ///      legs of one transaction in different tokens, one each way, are a swap; anything else is ambiguous.
    function _onLeg(LogRecord calldata log, Chain storage ch) internal {
        address a = address(uint160(log.topic1));
        bool out = a != ch.poolManager && a != ch.router;
        bytes32 lk = _key(log.chainId, out ? log.topic1 : log.topic2);
        if (!_count(lk)) return;
        uint256 amount = _word(log.data, 0);
        if (amount == 0) return; // a zero leg proves nothing (anyone can make one), and the cap counted it
        Legs storage p = leaders[lk].legs;
        if (p.txHash != log.txHash) {
            delete leaders[lk].legs; // a leftover from an earlier transaction drops
            p.txHash = log.txHash;
        }
        if (p.done) return;
        address token = log.contractAddress;
        if (out) {
            if (p.outToken == address(0)) p.outToken = token;
            else if (p.outToken != token) return _ambiguous(p, log.chainId, lk);
            p.outAmount += amount;
        } else {
            if (p.inToken == address(0)) p.inToken = token;
            else if (p.inToken != token) return _ambiguous(p, log.chainId, lk);
            p.inAmount += amount;
        }
        if (p.outToken == address(0) || p.inToken == address(0)) return;
        if (p.outToken == p.inToken) return _ambiguous(p, log.chainId, lk); // a refund, not a trade
        p.done = true;
        _start(
            Fan({
                lk: lk,
                eventKey: _eventKey(log),
                chainId: uint64(log.chainId),
                action: Kinds.COPY_SWAP,
                closing: false,
                soldIndex: p.outToken == ch.usdc ? 0 : 1,
                cursor: 0,
                at: uint48(block.timestamp),
                born: _listings,
                a: p.outAmount,
                b: p.inAmount
            })
        );
    }

    function _ambiguous(Legs storage p, uint256 chainId, bytes32 lk) internal {
        p.done = true;
        emit Ambiguous(chainId, leaders[lk].who, p.txHash);
    }

    /// @dev Counts a reaction against the leader's day; over the cap it stops watching the leader until tomorrow.
    function _count(bytes32 lk) internal returns (bool) {
        Leader storage l = leaders[lk];
        if (l.capped || paused) return false;
        uint32 today = uint32(block.timestamp / 1 days);
        if (l.day != today) {
            l.day = today;
            l.count = 0;
        }
        bool full = !_countTotal();
        if (++l.count <= dailyCap && !full) return true;
        l.capped = true;
        _watch(lk, l); // its mints and trades go unheard until tomorrow; its closes are still heard
        _capped.push(lk);
        _syncCron();
        emit LeaderCapped(l.chainId, l.who, today);
        return false;
    }

    /// @dev Counts a leader's close against its own closes today: a leader closing more than `dailyCap` positions a
    ///      day spams its own followers, and the rest of its closes that day go unsent.
    function _countClose(bytes32 lk) internal returns (bool) {
        Leader storage l = leaders[lk];
        uint32 today = uint32(block.timestamp / 1 days);
        if (l.closeDay != today) {
            l.closeDay = today;
            l.closes = 0;
        }
        return ++l.closes <= dailyCap;
    }

    /// @dev Counts a reaction against the day's total for all leaders; false past it.
    function _countTotal() internal returns (bool) {
        uint32 today = uint32(block.timestamp / 1 days);
        if (totalDay != today) {
            totalDay = today;
            totalCount = 0;
        }
        return ++totalCount <= dailyTotal;
    }

    // ---------------------------------------------------------------- sending

    /// @dev Sends a new event to as many followers as this reaction may; the rest wait in the queue.
    function _start(Fan memory e) internal {
        e.cursor = uint32(_followers[_listKey(e.lk, e.action)].length);
        (uint256 cursor,,) = _fanOut(e, MAX_SENDS_PER_REACTION, MAX_VISITS_PER_REACTION);
        if (cursor == 0) return;
        e.cursor = uint32(cursor);
        _queue.push(e);
        _syncCron();
        emit CopyQueued(e.chainId, leaders[e.lk].who, e.eventKey, cursor);
    }

    /// @dev Visits the event's followers from its cursor down, calling each one worth calling, until the reaction's
    ///      sends or visits run out (or the fuel does). Returns the new cursor and what is left of both.
    function _fanOut(Fan memory e, uint256 sends, uint256 visits) internal returns (uint256 i, uint256, uint256) {
        bytes32[] storage list = _followers[_listKey(e.lk, e.action)];
        i = e.cursor < list.length ? e.cursor : list.length; // the list may have shrunk since
        while (i != 0 && sends != 0 && visits != 0) {
            if (address(this).balance < fuelFloor) {
                emit FuelLow(address(this).balance);
                return (i, 0, 0);
            }
            bytes32 fk = list[--i];
            --visits;
            Mirror storage m = _follows[fk];
            // a position is copied on its own chain only: the copy reads it where it lives
            if (e.action == Kinds.COPY_LP && m.chainId != e.chainId) continue;
            uint8 c = _callable(fk, m, e);
            if (c == CALL) {
                _send(m, e);
                --sends;
            } else if (c == SKIP_UNLISTED) {
                --sends; // taking a follow off its list costs about a send: it counts as one
            }
        }
        return (i, sends, visits);
    }

    uint8 internal constant CALL = 0;
    uint8 internal constant SKIP = 1;
    uint8 internal constant SKIP_UNLISTED = 2;

    /// @dev A follow is worth calling: live (an expired swap follow leaves its leader's list here) and its
    ///      follower's budget covers a copy. A leader's close always goes to a listed position follow, paused,
    ///      expired or short of budget: its copy must never stay open after the leader left.
    function _callable(bytes32 fk, Mirror storage m, Fan memory e) internal returns (uint8) {
        // taking a follow off a list moves the list's last one into its place: one listed after this event started
        // can land where the event has yet to go, and never gets a trade from before it followed
        if (m.listedAt > e.born) return SKIP;
        if (e.closing) return CALL;
        if (!_live(m)) {
            if (_want(m)) return SKIP;
            _list(fk, m, false);
            return SKIP_UNLISTED;
        }
        bytes32 ok = _key(m.chainId, uint256(uint160(m.owner)));
        if (budgets[ok] < minBudget[m.chainId]) {
            emit CopyHeld(m.chainId, m.followId, e.eventKey, 5); // Reasons.BUDGET_EMPTY
            // a swap follow leaves the list until a top-up, so its leader's trades stop costing fuel for it; a position
            // follow stays on, held, to hear the leader close
            if (m.action != Kinds.COPY_SWAP) return SKIP;
            _list(fk, m, false);
            _wait(ok, fk, m);
            return SKIP_UNLISTED;
        }
        return CALL;
    }

    function _send(Mirror storage m, Fan memory e) internal {
        uint256 chainId = m.chainId;
        bytes memory payload;
        if (e.action == Kinds.COPY_LP) {
            payload = abi.encodeWithSignature(
                "copyLp(address,uint256,uint32,uint256,bool,bytes32)",
                address(0), // Reactive replaces this with the Copier's address
                m.followId,
                m.version,
                e.a,
                e.closing,
                e.eventKey
            );
        } else {
            // the same tokens on the follow's chain (it may be the other one)
            Chain storage dest = chains[chainId];
            (address tIn, address tOut) = e.soldIndex == 0 ? (dest.usdc, dest.weth) : (dest.weth, dest.usdc);
            payload = abi.encodeWithSignature(
                "copySwap(address,uint256,uint32,address,uint256,address,uint256,bytes32)",
                address(0),
                m.followId,
                m.version,
                tIn,
                e.a,
                tOut,
                e.b,
                e.eventKey
            );
        }
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: chainId, recipient: chains[chainId].copyExecutor, gasLimit: gasFor[e.action], payload: payload
            })
        );
        emit CopySent(chainId, m.followId, e.eventKey, e.action);
    }

    /// @dev Continues the queue, oldest first, as far as one reaction may.
    function _drain() internal {
        if (paused) return;
        uint256 h = queueHead;
        uint256 n = _queue.length;
        uint256 sends = MAX_SENDS_PER_REACTION;
        uint256 visits = MAX_VISITS_PER_REACTION;
        while (h < n && sends != 0 && visits != 0) {
            Fan memory e = _queue[h];
            uint256 cursor;
            // a copy that late is no longer the leader's trade; a close is still owed, however late
            if (!e.closing && block.timestamp > uint256(e.at) + MAX_QUEUE_AGE) {
                emit QueueDropped(e.chainId, e.eventKey, e.cursor);
                --visits; // a reaction drops a bounded number too
            } else {
                (cursor, sends, visits) = _fanOut(e, sends, visits);
            }
            if (cursor != 0) {
                _queue[h].cursor = uint32(cursor);
                break;
            }
            delete _queue[h];
            ++h;
        }
        queueHead = h;
        _syncCron();
    }

    /// @dev The slow cron: lifts caps from an earlier day, lists follows still waiting after a top-up, and drains the
    ///      queue in case no copy came back. Each lift or listing may subscribe to up to 10 events, so a tick does a
    ///      few of both together. Caps are lifted oldest first: they were capped in order, so the first one capped
    ///      today ends the walk.
    function _onTick() internal {
        uint32 today = uint32(block.timestamp / 1 days);
        uint256 left = MAX_LIFTS_PER_TICK;
        uint256 h = cappedHead;
        uint256 n = _capped.length;
        while (h < n && left != 0) {
            bytes32 lk = _capped[h];
            Leader storage l = leaders[lk];
            if (l.day == today) break;
            delete _capped[h];
            ++h;
            --left;
            l.capped = false;
            _watch(lk, l); // watched again as its follows need
        }
        cappedHead = h;
        // follows still waiting after a top-up, on a tick with no cap to lift and no queue to drain (a listing costs
        // about three lifts)
        left = left == MAX_LIFTS_PER_TICK && _queue.length == queueHead ? MAX_RELISTS_PER_TICK : 0;
        h = relistHead;
        n = _relist.length;
        while (h < n && left != 0) {
            bytes32 ok = _relist[h];
            // an owner whose budget fell again leaves the queue: its next top-up queues it again
            bool funded = budgets[ok] >= minBudget[_ownerChain[ok]];
            if (funded) left = _relistSome(ok, left);
            if (funded && _waiting[ok].length != 0) break; // more on the next tick
            _relistQueued[ok] = false;
            delete _relist[h];
            ++h;
        }
        relistHead = h;
        _drain();
    }

    function _syncCron() internal {
        bool want = _capped.length > cappedHead || _queue.length > queueHead || _relist.length > relistHead;
        if (want == cronOn) return;
        cronOn = want;
        if (want) {
            SYSTEM.subscribe(block.chainid, CRON_EMITTER, CRON1000_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        } else {
            SYSTEM.unsubscribe(block.chainid, CRON_EMITTER, CRON1000_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        }
    }

    // ---------------------------------------------------------------- setup

    function _addChain(uint256 chainId, Chain memory c) internal {
        if (chains[chainId].copyExecutor != address(0) || c.copyExecutor == address(0)) revert BadChain();
        chains[chainId] = c;
        chainList.push(chainId);
        SYSTEM.subscribe(chainId, c.copyExecutor, FOLLOW_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(chainId, c.copyExecutor, DONE_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(chainId, c.copyExecutor, BUDGET_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(chainId, c.copyExecutor, CHARGED_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function addChain(uint256 chainId, Chain calldata c) external onlyOwner {
        _addChain(chainId, c);
    }

    function setGas(uint8 action, uint64 gas_) external onlyOwner {
        gasFor[action] = gas_;
    }

    function setLimits(uint16 dailyCap_, uint32 dailyTotal_, uint256 fuelFloor_) external onlyOwner {
        dailyCap = dailyCap_;
        dailyTotal = dailyTotal_;
        fuelFloor = fuelFloor_;
    }

    function setMinBudget(uint256 chainId, uint256 amount) external onlyOwner {
        minBudget[chainId] = amount;
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
    }

    /// @notice Settles any debt with the system contract from this contract's balance. Anyone may call it.
    function coverDebt() external {
        _coverDebt();
    }

    function withdraw(uint256 amount, address payable to) external onlyOwner {
        _pay(to, amount);
    }

    // ---------------------------------------------------------------- views

    function follow(uint256 chainId, uint256 followId) external view returns (Mirror memory) {
        return _follows[_key(chainId, followId)];
    }

    /// @notice The follows listed under a leader for one kind (Kinds.COPY_LP or Kinds.COPY_SWAP).
    function followersOf(uint256 chainId, address leader, uint8 action) external view returns (bytes32[] memory) {
        return _followers[_listKey(_key(chainId, uint256(uint160(leader))), action)];
    }

    function queued() external view returns (uint256) {
        return _queue.length - queueHead;
    }

    // ---------------------------------------------------------------- helpers

    function _key(uint256 chainId, uint256 id) internal pure returns (bytes32) {
        return keccak256(abi.encode(chainId, id));
    }

    function _listKey(bytes32 lk, uint8 action) internal pure returns (bytes32) {
        return keccak256(abi.encode(lk, action));
    }

    /// @dev Names a leader's event on every chain: its chain, transaction and log. The CopyExecutor copies each
    ///      (follow, event) once.
    function _eventKey(LogRecord calldata log) internal pure returns (bytes32) {
        return keccak256(abi.encode(log.chainId, log.txHash, log.logIndex));
    }

    /// @dev The `i`th 32-byte word of an event's data (`BudgetChanged`: balance first; `Charged`: balance third).
    function _word(bytes calldata data, uint256 i) internal pure returns (uint256 x) {
        (x) = abi.decode(data[i * 32:i * 32 + 32], (uint256));
    }
}
