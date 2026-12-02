// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AbstractPayer} from "@reactive/src/base/AbstractPayer.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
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
///         liquidity visitors have added. Anyone can call it, on our listed pools only, a bounded step at a time and
///         with a bounded spend; the demo mover on Reactive calls it back on a cron to keep the demo pool moving.
contract PriceMover is IUnlockCallback, AbstractPayer {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using BalanceDeltaLibrary for BalanceDelta;

    IPoolManager public immutable poolManager;
    address public owner;
    /// @notice The Reactive contract allowed to move pools by callback (Reactive injects its address as `rvmId`).
    address public demoMover;
    /// @notice The furthest one call may move a pool, in ticks (about ±35 % at 3,000).
    int24 public maxStep = 3_000;
    /// @notice Our demo and Try pools: nobody can spend the reserve elsewhere.
    mapping(bytes32 => bool) public allowed;
    /// @notice The most one call may spend of an input token (0 = the whole reserve).
    mapping(address => uint256) public spendCap;

    /// @param targetTick What the caller asked for: the app compares it with `toTick` to know a trigger was crossed.
    event Moved(bytes32 indexed poolId, int24 fromTick, int24 toTick, int24 targetTick, address indexed by);

    error NotPoolManager();
    error NotOwner();
    error NotAllowed();
    error TooFar();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(IPoolManager poolManager_, IPayable callbackProxy_) AbstractPayer(callbackProxy_) {
        poolManager = poolManager_;
        owner = msg.sender;
    }

    /// @notice Swap the pool to `targetTick` (or as far as the capped reserve reaches; `Moved.toTick` says where).
    function moveTo(PoolKey calldata key, int24 targetTick) external returns (int24) {
        return _move(key, targetTick, msg.sender);
    }

    /// @notice The demo mover's callback (through Reactive's callback proxy, which pays itself from this balance).
    function moveByReactive(address rvmId, PoolKey calldata key, int24 targetTick) external onlyServiceProvider {
        if (rvmId != demoMover) revert NotAllowed();
        _move(key, targetTick, rvmId);
    }

    function _move(PoolKey calldata key, int24 targetTick, address by) internal returns (int24 tickAfter) {
        PoolId id = key.toId();
        if (!allowed[PoolId.unwrap(id)]) revert NotAllowed();
        (, int24 tickBefore,,) = poolManager.getSlot0(id);
        if (tickBefore == targetTick) return tickBefore;
        int256 step = int256(targetTick) - tickBefore;
        if (step > maxStep || step < -int256(maxStep)) revert TooFar();
        bool zeroForOne = targetTick < tickBefore;
        poolManager.unlock(abi.encode(key, zeroForOne, TickMath.getSqrtPriceAtTick(targetTick)));
        (, tickAfter,,) = poolManager.getSlot0(id);
        emit Moved(PoolId.unwrap(id), tickBefore, tickAfter, targetTick, by);
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        (PoolKey memory key, bool zeroForOne, uint160 limit) = abi.decode(data, (PoolKey, bool, uint160));
        Currency input = zeroForOne ? key.currency0 : key.currency1;
        address token = Currency.unwrap(input);
        uint256 reserve = token == address(0) ? address(this).balance : IERC20Min(token).balanceOf(address(this));
        uint256 cap = spendCap[token];
        if (cap != 0 && cap < reserve) reserve = cap;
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

    // ---------------------------------------------------------------- owner

    function allow(PoolKey calldata key, bool on) external onlyOwner {
        allowed[PoolId.unwrap(key.toId())] = on;
    }

    function setDemoMover(address demoMover_) external onlyOwner {
        demoMover = demoMover_;
    }

    function setMaxStep(int24 maxStep_) external onlyOwner {
        maxStep = maxStep_;
    }

    function setSpendCap(address token, uint256 cap) external onlyOwner {
        spendCap[token] = cap;
    }

    function withdraw(address token, uint256 amount, address to) external onlyOwner {
        if (token == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else if (!IERC20Min(token).transfer(to, amount)) {
            revert TransferFailed();
        }
    }

    /// @notice Pays any callback debt to the proxy (anyone may call it; it spends this contract's ETH).
    function coverDebt() external {
        _coverDebt();
    }
}
