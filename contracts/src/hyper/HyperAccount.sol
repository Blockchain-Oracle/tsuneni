// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {HyperCore} from "./HyperCore.sol";

/// @title HyperAccount
/// @notice A user's own account on Hyperliquid, held by a contract only they control. Its HyperCore balance and
///         positions are theirs: only the owner can withdraw, close or send anything (`act` passes any CoreWriter
///         action through), and only the owner can switch the hedge off. The operator (Tsuneni's HedgeExecutor)
///         can do one thing: place an immediate-or-cancel order on a perp the owner allowed, under the owner's size
///         cap and within `maxDevBps` of the mark price. No admin, no upgrade: if Tsuneni disappears, the owner
///         calls this contract directly.
/// @dev A contract gets a HyperCore account the first time it receives a Core asset (Hyperliquid charges 1 USDC to
///      activate it); before that its CoreWriter actions do nothing. Fund it by sending USDC to its address on
///      Hyperliquid.
contract HyperAccount {
    address public immutable owner;
    address public immutable operator;
    /// @notice The operator may trade (the owner's switch).
    bool public operatorOn = true;
    /// @notice The furthest an operator's order price may sit from the mark, in basis points.
    uint16 public maxDevBps = 300;
    /// @notice Per perp: the largest position the operator may build, in 1e8 × the coin (0 = not allowed).
    mapping(uint32 => uint64) public capOf;
    /// @notice When the operator last grew a position: an order runs a moment after its block, so the next one that
    ///         grows it waits GROW_GAP (10 s) and reads the position after the first (the cap can't be passed twice over)
    mapping(uint32 => uint256) public grewAt;

    event Ordered(uint32 indexed asset, bool isBuy, uint64 limitPx, uint64 sz, bool reduceOnly, uint128 cloid);
    event OperatorSet(bool on);
    event CapSet(uint32 indexed asset, uint64 cap);
    event MaxDevSet(uint16 bps);
    event Acted(bytes action);

    error NotOwner();
    error NotOperator();
    error OverCap();
    error OffMark();
    error TooSoon();

    /// @dev The least time between two orders that grow the short. A CoreWriter order lands a moment after its block
    ///      (measured 0.37–0.45 s; Hyperliquid's docs allow a few seconds), so the position read by a second order
    ///      sooner than this may not include the first, and the cap check would miss it.
    uint256 internal constant GROW_GAP = 10;
    error TransferFailed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address owner_, address operator_, uint32 asset, uint64 cap) {
        owner = owner_;
        operator = operator_;
        capOf[asset] = cap;
        emit CapSet(asset, cap);
    }

    // ---------------------------------------------------------------- the operator

    /// @notice An immediate-or-cancel order on an allowed perp. A reducing order is always allowed; an order that
    ///         grows the position must keep it within the owner's cap.
    function order(uint32 asset, bool isBuy, uint64 limitPx, uint64 sz, bool reduceOnly, uint128 cloid) external {
        if (msg.sender != operator || !operatorOn) revert NotOperator();
        uint8 szDec = HyperCore.szDecimals(asset);
        uint64 mark = HyperCore.markPx(asset);
        uint256 markE8 = uint256(mark) * 10 ** (2 + uint256(szDec));
        uint256 dev = limitPx > markE8 ? limitPx - markE8 : markE8 - limitPx;
        if (dev * 10_000 > markE8 * maxDevBps) revert OffMark();
        if (!reduceOnly) {
            uint256 last = grewAt[asset];
            if (last != 0 && block.timestamp < last + GROW_GAP) revert TooSoon();
            grewAt[asset] = block.timestamp;
            int256 szi = int256(HyperCore.position(address(this), asset)) * int256(10 ** (8 - uint256(szDec)));
            int256 next = isBuy ? szi + int256(uint256(sz)) : szi - int256(uint256(sz));
            uint256 size = next < 0 ? uint256(-next) : uint256(next);
            if (size > capOf[asset]) revert OverCap();
        }
        HyperCore.ioc(asset, isBuy, limitPx, sz, reduceOnly, cloid);
        emit Ordered(asset, isBuy, limitPx, sz, reduceOnly, cloid);
    }

    // ---------------------------------------------------------------- the owner

    function setOperator(bool on) external onlyOwner {
        operatorOn = on;
        emit OperatorSet(on);
    }

    function setCap(uint32 asset, uint64 cap) external onlyOwner {
        capOf[asset] = cap;
        emit CapSet(asset, cap);
    }

    function setMaxDev(uint16 bps) external onlyOwner {
        maxDevBps = bps;
        emit MaxDevSet(bps);
    }

    /// @notice Any CoreWriter action from this account: close a position, send USDC to yourself on Hyperliquid
    ///         (send asset, action 13), move USDC between spot and perps (action 7), withdraw to HyperEVM.
    function act(bytes calldata action) external onlyOwner {
        HyperCore.send(action);
        emit Acted(action);
    }

    /// @notice Anything that reached this contract on HyperEVM (HYPE, or a token bridged back from Core).
    function sweep(address token, address to, uint256 amount) external onlyOwner {
        bool ok;
        if (token == address(0)) {
            (ok,) = to.call{value: amount}("");
        } else {
            bytes memory out;
            (ok, out) = token.call(abi.encodeWithSignature("transfer(address,uint256)", to, amount));
            ok = ok && (out.length == 0 || abi.decode(out, (bool)));
        }
        if (!ok) revert TransferFailed();
    }

    receive() external payable {}
}
