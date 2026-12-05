// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @title HyperCore
/// @notice What a HyperEVM contract can read from and write to Hyperliquid's order books (HyperCore). Addresses,
///         encodings and units from Hyperliquid's own library (refs/hyper-evm-lib: `HLConstants.sol`,
///         `CoreWriterLib.sol`, `PrecompileLib.sol`), each read checked live on chain 999 (ETH perp = asset 1,
///         szDecimals 4, mark 1318.60 returned as 131860).
/// @dev Units: an order's price and size are both 1e8 × the human value. A perp's mark price comes back with
///      `6 - szDecimals` decimals; a position's size (`szi`, negative = short) with `szDecimals`.
library HyperCore {
    address internal constant CORE_WRITER = 0x3333333333333333333333333333333333333333;
    address internal constant POSITION = 0x0000000000000000000000000000000000000800;
    address internal constant MARK_PX = 0x0000000000000000000000000000000000000806;
    address internal constant PERP_ASSET_INFO = 0x000000000000000000000000000000000000080a;
    /// @dev Whether an address has an account on HyperCore yet (its first USDC in opens one). CoreWriter drops an
    ///      action from an address without one, silently.
    address internal constant CORE_USER_EXISTS = 0x0000000000000000000000000000000000000810;

    uint24 internal constant LIMIT_ORDER = 1;
    uint8 internal constant TIF_IOC = 3;

    struct Position {
        int64 szi;
        uint64 entryNtl;
        int64 isolatedRawUsd;
        uint32 leverage;
        bool isIsolated;
    }

    struct PerpAssetInfo {
        string coin;
        uint32 marginTableId;
        uint8 szDecimals;
        uint8 maxLeverage;
        bool onlyIsolated;
    }

    error PrecompileFailed(address precompile);

    function position(address user, uint32 asset) internal view returns (int64 szi) {
        (bool ok, bytes memory out) = POSITION.staticcall(abi.encode(user, asset));
        if (!ok || out.length == 0) revert PrecompileFailed(POSITION);
        szi = abi.decode(out, (Position)).szi;
    }

    function markPx(uint32 asset) internal view returns (uint64 px) {
        (bool ok, bytes memory out) = MARK_PX.staticcall(abi.encode(asset));
        if (!ok || out.length == 0) revert PrecompileFailed(MARK_PX);
        px = abi.decode(out, (uint64));
    }

    function exists(address user) internal view returns (bool) {
        (bool ok, bytes memory out) = CORE_USER_EXISTS.staticcall(abi.encode(user));
        if (!ok || out.length == 0) revert PrecompileFailed(CORE_USER_EXISTS);
        return abi.decode(out, (bool));
    }

    function szDecimals(uint32 asset) internal view returns (uint8) {
        (bool ok, bytes memory out) = PERP_ASSET_INFO.staticcall(abi.encode(asset));
        if (!ok || out.length == 0) revert PrecompileFailed(PERP_ASSET_INFO);
        return abi.decode(out, (PerpAssetInfo)).szDecimals;
    }

    /// @notice Any raw CoreWriter action (the owner's way to do anything with their account).
    function send(bytes calldata action) internal {
        ICoreWriter(CORE_WRITER).sendRawAction(action);
    }

    /// @notice An immediate-or-cancel limit order, as CoreWriter expects it (version 1, action 1). It runs on the
    ///         calling contract's own HyperCore account, a moment after this block (measured 0.37–0.45 s).
    function ioc(uint32 asset, bool isBuy, uint64 px, uint64 sz, bool reduceOnly, uint128 cloid) internal {
        ICoreWriter(CORE_WRITER).sendRawAction(
            abi.encodePacked(uint8(1), LIMIT_ORDER, abi.encode(asset, isBuy, px, sz, reduceOnly, TIF_IOC, cloid))
        );
    }

    /// @notice A mark price (6 - szDecimals decimals) moved by `bps` (up for a buy, down for a sell), rounded the
    ///         safe way to Hyperliquid's 5 significant figures, as an order price (1e8 × human).
    function limitPx(uint64 mark, uint8 szDec, uint16 bps, bool isBuy) internal pure returns (uint64) {
        uint256 p = isBuy ? (uint256(mark) * (10_000 + bps) + 9_999) / 10_000 : (uint256(mark) * (10_000 - bps)) / 10_000;
        uint256 digits;
        for (uint256 x = p; x != 0; x /= 10) ++digits;
        if (digits > 5) {
            uint256 f = 10 ** (digits - 5);
            uint256 r = (p / f) * f;
            if (isBuy && r < p) r += f;
            p = r;
        }
        return uint64(p * 10 ** (2 + uint256(szDec))); // 6 - szDec decimals → 8
    }
}

interface ICoreWriter {
    function sendRawAction(bytes calldata data) external;
}
