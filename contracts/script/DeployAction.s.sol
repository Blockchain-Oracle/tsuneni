// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {Executor} from "../src/Executor.sol";
import {PriceMover} from "../src/testnet/PriceMover.sol";

/// @notice Deploys the Executor and the PriceMover on an action chain (Base Sepolia or Unichain Sepolia).
/// Env: PRIVATE_KEY, POSITION_MANAGER, CALLBACK_PROXY, CHAIN_KEY (baseSepolia | unichainSepolia), PRICE_MOVER (optional).
contract DeployAction is Script {
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);
        IPositionManager posm = IPositionManager(vm.envAddress("POSITION_MANAGER"));
        address proxy = vm.envAddress("CALLBACK_PROXY");
        string memory chainKey = vm.envString("CHAIN_KEY");

        vm.startBroadcast(pk);
        Executor executor = new Executor(posm, IAllowanceTransfer(PERMIT2), proxy, address(0), deployer);
        // Reuse an existing PriceMover (and its reserve) when PRICE_MOVER is set.
        address existing = vm.envOr("PRICE_MOVER", address(0));
        PriceMover mover = existing != address(0) ? PriceMover(existing) : new PriceMover(posm.poolManager());
        vm.stopBroadcast();

        string memory obj = "action";
        vm.serializeAddress(obj, "executor", address(executor));
        vm.serializeAddress(obj, "priceMover", address(mover));
        vm.serializeAddress(obj, "positionManager", address(posm));
        vm.serializeAddress(obj, "poolManager", address(posm.poolManager()));
        vm.serializeAddress(obj, "callbackProxy", proxy);
        vm.serializeAddress(obj, "watcher", address(0)); // set by DeployWatcher
        string memory json = vm.serializeUint(obj, "chainId", block.chainid);
        vm.writeJson(json, "../packages/shared/addresses/testnet.json", string.concat(".", chainKey));
        console2.log("Executor", address(executor));
        console2.log("PriceMover", address(mover));
    }
}
