// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {HyperAccount} from "./HyperAccount.sol";

/// @title HyperAccountFactory
/// @notice Makes a user's HyperAccount, with the caller as its operator, at an address fixed by the pair (operator,
///         owner). Kept apart from the HedgeExecutor so each contract fits a HyperEVM small block (3M gas) and
///         deploys without big blocks.
contract HyperAccountFactory {
    event Created(address indexed operator, address indexed owner, address account);

    function create(address owner, uint32 asset, uint64 cap) external returns (address account) {
        account = address(new HyperAccount{salt: keccak256(abi.encode(msg.sender, owner))}(owner, msg.sender, asset, cap));
        emit Created(msg.sender, owner, account);
    }
}
