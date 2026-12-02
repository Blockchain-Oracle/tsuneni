// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IERC20Lite {
    function transfer(address, uint256) external returns (bool);
    function balanceOf(address) external view returns (uint256);
}

interface ITopUpFor {
    function topUpFor(address user) external payable;
}

/// @title TestnetFunder (Testnet only)
/// @notice Funds Try's test wallets: one transaction grants a batch of wallets their ETH for gas, WETH, USDC and a
///         gas budget on the Executor, from this contract's reserve. Only the funding route's operator can call it;
///         the route decides who gets what (per-wallet and per-IP limits, the human check) and queues requests, so
///         visitors arriving together share one transaction and never race the operator's nonce.
contract TestnetFunder {
    struct Grant {
        address wallet;
        uint128 eth; // for the wallet's own gas
        uint128 weth;
        uint128 usdc;
        uint128 budget; // the Executor gas budget (topUpFor)
    }

    address public owner;
    address public operator;
    address public immutable weth;
    address public immutable usdc;
    ITopUpFor public executor;

    event Funded(address indexed wallet, uint256 eth, uint256 weth, uint256 usdc, uint256 budget);

    error NotOwner();
    error NotOperator();
    error SendFailed();

    constructor(address operator_, address weth_, address usdc_, address executor_) {
        owner = msg.sender;
        operator = operator_;
        weth = weth_;
        usdc = usdc_;
        executor = ITopUpFor(executor_);
    }

    /// @notice Grants a batch; ETH comes from this contract's balance (send extra with the call to top it up).
    function fund(Grant[] calldata grants) external payable {
        if (msg.sender != operator) revert NotOperator();
        for (uint256 i; i < grants.length; ++i) {
            Grant calldata g = grants[i];
            if (g.eth != 0) {
                (bool ok,) = g.wallet.call{value: g.eth}("");
                if (!ok) revert SendFailed();
            }
            if (g.weth != 0 && !IERC20Lite(weth).transfer(g.wallet, g.weth)) revert SendFailed();
            if (g.usdc != 0 && !IERC20Lite(usdc).transfer(g.wallet, g.usdc)) revert SendFailed();
            if (g.budget != 0) executor.topUpFor{value: g.budget}(g.wallet);
            emit Funded(g.wallet, g.eth, g.weth, g.usdc, g.budget);
        }
    }

    /// @notice What the reserve holds, for the route's "days left".
    function reserve() external view returns (uint256 eth, uint256 wethBal, uint256 usdcBal) {
        return (address(this).balance, IERC20Lite(weth).balanceOf(address(this)), IERC20Lite(usdc).balanceOf(address(this)));
    }

    // ---------------------------------------------------------------- owner

    function setOperator(address operator_) external {
        if (msg.sender != owner) revert NotOwner();
        operator = operator_;
    }

    function setExecutor(address executor_) external {
        if (msg.sender != owner) revert NotOwner();
        executor = ITopUpFor(executor_);
    }

    function withdraw(address token, uint256 amount, address to) external {
        if (msg.sender != owner) revert NotOwner();
        if (token == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert SendFailed();
        } else if (!IERC20Lite(token).transfer(to, amount)) {
            revert SendFailed();
        }
    }

    receive() external payable {}
}
