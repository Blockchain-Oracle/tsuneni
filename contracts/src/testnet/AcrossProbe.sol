// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IERC20P {
    function transfer(address, uint256) external returns (bool);
}

/// @title AcrossProbe (Testnet spike only)
/// @notice Receives an Across fill with a message, records what arrived, and forwards the tokens to its owner at once,
///         so nothing stays here. Proves the Testnet relayer fills message-carrying deposits to a contract recipient.
contract AcrossProbe {
    address public immutable owner;

    event Received(address indexed token, uint256 amount, address indexed relayer, bytes message, uint256 at);

    constructor() {
        owner = msg.sender;
    }

    function handleV3AcrossMessage(address tokenSent, uint256 amount, address relayer, bytes memory message) external {
        emit Received(tokenSent, amount, relayer, message, block.timestamp);
        IERC20P(tokenSent).transfer(owner, amount);
    }
}
