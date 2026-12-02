// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";

interface IERC20Min {
    function balanceOf(address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
}

/// @title PriceMover (Testnet only)
/// @notice "Move the price": a real swap on one of our testnet pools, paid from this contract's own reserve, that
///         stops at a target tick. Moving *to a price* rather than by an amount reaches a rule's trigger however much
///         liquidity visitors have added. Anyone can call it; it spends only its reserve and keeps what it receives.
contract PriceMover is IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using BalanceDeltaLibrary for BalanceDelta;

    IPoolManager public immutable poolManager;
    address public owner;

    event Moved(bytes32 indexed poolId, int24 fromTick, int24 toTick, address indexed by);

    error NotPoolManager();
    error NotOwner();
    error TransferFailed();

    constructor(IPoolManager poolManager_) {
        poolManager = poolManager_;
        owner = msg.sender;
    }

    /// @notice Swap the pool to `targetTick` (or as far as the reserve reaches).
    function moveTo(PoolKey calldata key, int24 targetTick) external returns (int24 tickAfter) {
        (, int24 tickBefore,,) = poolManager.getSlot0(key.toId());
        if (tickBefore == targetTick) return tickBefore;
        bool zeroForOne = targetTick < tickBefore;
        poolManager.unlock(abi.encode(key, zeroForOne, TickMath.getSqrtPriceAtTick(targetTick)));
        (, tickAfter,,) = poolManager.getSlot0(key.toId());
        emit Moved(bytes32(uint256(keccak256(abi.encode(key)))), tickBefore, tickAfter, msg.sender);
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        (PoolKey memory key, bool zeroForOne, uint160 limit) = abi.decode(data, (PoolKey, bool, uint160));
        Currency input = zeroForOne ? key.currency0 : key.currency1;
        uint256 reserve = Currency.unwrap(input) == address(0)
            ? address(this).balance
            : IERC20Min(Currency.unwrap(input)).balanceOf(address(this));
        BalanceDelta delta = poolManager.swap(
            key, SwapParams({zeroForOne: zeroForOne, amountSpecified: -int256(reserve), sqrtPriceLimitX96: limit}), ""
        );
        _settle(key.currency0, delta.amount0());
        _settle(key.currency1, delta.amount1());
        return "";
    }

    /// @dev Pay what we owe the pool; take what it owes us (kept here as reserve).
    function _settle(Currency currency, int128 amount) internal {
        if (amount < 0) {
            uint256 owe = uint256(uint128(-amount));
            poolManager.sync(currency);
            if (Currency.unwrap(currency) == address(0)) {
                poolManager.settle{value: owe}(); // native ETH pools
            } else {
                if (!IERC20Min(Currency.unwrap(currency)).transfer(address(poolManager), owe)) revert TransferFailed();
                poolManager.settle();
            }
        } else if (amount > 0) {
            poolManager.take(currency, address(this), uint256(uint128(amount)));
        }
    }

    function withdraw(address token, uint256 amount, address to) external {
        if (msg.sender != owner) revert NotOwner();
        if (token == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else if (!IERC20Min(token).transfer(to, amount)) {
            revert TransferFailed();
        }
    }

    receive() external payable {} // the native-ETH reserve, and ETH the pool pays out
}
