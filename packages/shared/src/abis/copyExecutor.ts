// Generated from contracts/out (forge build). Regenerate after any contract change:
// python3 packages/shared/scripts/abis.py
export const copyExecutorAbi = [
 {
  "type": "constructor",
  "inputs": [
   {
    "name": "posm_",
    "type": "address",
    "internalType": "contract IPositionManager"
   },
   {
    "name": "permit2_",
    "type": "address",
    "internalType": "contract IAllowanceTransfer"
   },
   {
    "name": "weth_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "callbackProxy_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "executor_",
    "type": "address",
    "internalType": "contract IRulesFor"
   },
   {
    "name": "copier_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "guardian_",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "payable"
 },
 {
  "type": "receive",
  "stateMutability": "payable"
 },
 {
  "type": "function",
  "name": "GAS_RESERVE",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "MAX_FOLLOWS",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "MAX_SLIPPAGE_BPS",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint16",
    "internalType": "uint16"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "PROXY_OVERHEAD",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "actLp",
  "inputs": [
   {
    "name": "followId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "leaderTokenId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "closing",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "uint8",
    "internalType": "uint8"
   },
   {
    "name": "",
    "type": "uint8",
    "internalType": "uint8"
   },
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "actSwap",
  "inputs": [
   {
    "name": "followId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "tokenIn",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "amountIn",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "tokenOut",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "amountOut",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "uint8",
    "internalType": "uint8"
   },
   {
    "name": "",
    "type": "uint8",
    "internalType": "uint8"
   },
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "budget",
  "inputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "callbackProxy",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "copier",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "copyLp",
  "inputs": [
   {
    "name": "rvmId",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "followId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "version",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "leaderTokenId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "closing",
    "type": "bool",
    "internalType": "bool"
   },
   {
    "name": "eventKey",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "copyOf",
  "inputs": [
   {
    "name": "",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "copySwap",
  "inputs": [
   {
    "name": "rvmId",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "followId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "version",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "tokenIn",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "amountIn",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "tokenOut",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "amountOut",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "eventKey",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "coverDebt",
  "inputs": [],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "editFollow",
  "inputs": [
   {
    "name": "id",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "x",
    "type": "tuple",
    "internalType": "struct FollowInput",
    "components": [
     {
      "name": "action",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "side",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "payout",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "slippageBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "shareBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "maxPerDay",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "interval",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "expiresAt",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "sourceChainId",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "leader",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "pool",
      "type": "tuple",
      "internalType": "struct PoolKey",
      "components": [
       {
        "name": "currency0",
        "type": "address",
        "internalType": "Currency"
       },
       {
        "name": "currency1",
        "type": "address",
        "internalType": "Currency"
       },
       {
        "name": "fee",
        "type": "uint24",
        "internalType": "uint24"
       },
       {
        "name": "tickSpacing",
        "type": "int24",
        "internalType": "int24"
       },
       {
        "name": "hooks",
        "type": "address",
        "internalType": "contract IHooks"
       }
      ]
     },
     {
      "name": "cap0",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "cap1",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "dayCap0",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "dayCap1",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "protect",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "belowTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "aboveTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "minValue0",
      "type": "uint128",
      "internalType": "uint128"
     }
    ]
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "executor",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "contract IRulesFor"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "float",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "follow",
  "inputs": [
   {
    "name": "inputs",
    "type": "tuple[]",
    "internalType": "struct FollowInput[]",
    "components": [
     {
      "name": "action",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "side",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "payout",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "slippageBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "shareBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "maxPerDay",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "interval",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "expiresAt",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "sourceChainId",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "leader",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "pool",
      "type": "tuple",
      "internalType": "struct PoolKey",
      "components": [
       {
        "name": "currency0",
        "type": "address",
        "internalType": "Currency"
       },
       {
        "name": "currency1",
        "type": "address",
        "internalType": "Currency"
       },
       {
        "name": "fee",
        "type": "uint24",
        "internalType": "uint24"
       },
       {
        "name": "tickSpacing",
        "type": "int24",
        "internalType": "int24"
       },
       {
        "name": "hooks",
        "type": "address",
        "internalType": "contract IHooks"
       }
      ]
     },
     {
      "name": "cap0",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "cap1",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "dayCap0",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "dayCap1",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "protect",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "belowTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "aboveTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "minValue0",
      "type": "uint128",
      "internalType": "uint128"
     }
    ]
   }
  ],
  "outputs": [
   {
    "name": "ids",
    "type": "uint256[]",
    "internalType": "uint256[]"
   }
  ],
  "stateMutability": "payable"
 },
 {
  "type": "function",
  "name": "followsOf",
  "inputs": [
   {
    "name": "user",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "uint256[]",
    "internalType": "uint256[]"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "getFollow",
  "inputs": [
   {
    "name": "id",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "tuple",
    "internalType": "struct Follow",
    "components": [
     {
      "name": "owner",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "doneToday",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "day",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "lastAt",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "spent0",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "spent1",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "v",
      "type": "tuple",
      "internalType": "struct FollowView",
      "components": [
       {
        "name": "version",
        "type": "uint32",
        "internalType": "uint32"
       },
       {
        "name": "action",
        "type": "uint8",
        "internalType": "uint8"
       },
       {
        "name": "status",
        "type": "uint8",
        "internalType": "uint8"
       },
       {
        "name": "side",
        "type": "uint8",
        "internalType": "uint8"
       },
       {
        "name": "payout",
        "type": "uint8",
        "internalType": "uint8"
       },
       {
        "name": "slippageBps",
        "type": "uint16",
        "internalType": "uint16"
       },
       {
        "name": "shareBps",
        "type": "uint16",
        "internalType": "uint16"
       },
       {
        "name": "maxPerDay",
        "type": "uint16",
        "internalType": "uint16"
       },
       {
        "name": "interval",
        "type": "uint32",
        "internalType": "uint32"
       },
       {
        "name": "expiresAt",
        "type": "uint48",
        "internalType": "uint48"
       },
       {
        "name": "maxDrift",
        "type": "int24",
        "internalType": "int24"
       },
       {
        "name": "sourceChainId",
        "type": "uint64",
        "internalType": "uint64"
       },
       {
        "name": "leader",
        "type": "address",
        "internalType": "address"
       },
       {
        "name": "pool",
        "type": "bytes32",
        "internalType": "bytes32"
       },
       {
        "name": "cap0",
        "type": "uint128",
        "internalType": "uint128"
       },
       {
        "name": "cap1",
        "type": "uint128",
        "internalType": "uint128"
       },
       {
        "name": "dayCap0",
        "type": "uint128",
        "internalType": "uint128"
       },
       {
        "name": "dayCap1",
        "type": "uint128",
        "internalType": "uint128"
       },
       {
        "name": "protect",
        "type": "uint8",
        "internalType": "uint8"
       },
       {
        "name": "belowTicks",
        "type": "int24",
        "internalType": "int24"
       },
       {
        "name": "aboveTicks",
        "type": "int24",
        "internalType": "int24"
       },
       {
        "name": "minValue0",
        "type": "uint128",
        "internalType": "uint128"
       }
      ]
     }
    ]
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "guardian",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "liveFollows",
  "inputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "nextFollowId",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "owed",
  "inputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "owner",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "pauseFollows",
  "inputs": [
   {
    "name": "ids",
    "type": "uint256[]",
    "internalType": "uint256[]"
   },
   {
    "name": "pause",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "paused",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "pay",
  "inputs": [
   {
    "name": "amount",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "permit2",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "contract IAllowanceTransfer"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "poolManager",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "contract IPoolManager"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "posm",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "contract IPositionManager"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "seen",
  "inputs": [
   {
    "name": "",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "setCopier",
  "inputs": [
   {
    "name": "copier_",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "setPaused",
  "inputs": [
   {
    "name": "paused_",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "swapStep",
  "inputs": [
   {
    "name": "key",
    "type": "tuple",
    "internalType": "struct PoolKey",
    "components": [
     {
      "name": "currency0",
      "type": "address",
      "internalType": "Currency"
     },
     {
      "name": "currency1",
      "type": "address",
      "internalType": "Currency"
     },
     {
      "name": "fee",
      "type": "uint24",
      "internalType": "uint24"
     },
     {
      "name": "tickSpacing",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "hooks",
      "type": "address",
      "internalType": "contract IHooks"
     }
    ]
   },
   {
    "name": "zeroForOne",
    "type": "bool",
    "internalType": "bool"
   },
   {
    "name": "amountIn",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "slippageBps",
    "type": "uint16",
    "internalType": "uint16"
   },
   {
    "name": "minOut",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [
   {
    "name": "spent",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "out",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "topUp",
  "inputs": [],
  "outputs": [],
  "stateMutability": "payable"
 },
 {
  "type": "function",
  "name": "totalBudgets",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "unfollow",
  "inputs": [
   {
    "name": "ids",
    "type": "uint256[]",
    "internalType": "uint256[]"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "unlockCallback",
  "inputs": [
   {
    "name": "data",
    "type": "bytes",
    "internalType": "bytes"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bytes",
    "internalType": "bytes"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "weth",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "withdrawBudget",
  "inputs": [
   {
    "name": "amount",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "withdrawFloat",
  "inputs": [
   {
    "name": "amount",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "to",
    "type": "address",
    "internalType": "address payable"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "event",
  "name": "BudgetChanged",
  "inputs": [
   {
    "name": "user",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "balance",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "owed",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "CallbackRejected",
  "inputs": [
   {
    "name": "rvmId",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "eventKey",
    "type": "bytes32",
    "indexed": false,
    "internalType": "bytes32"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Charged",
  "inputs": [
   {
    "name": "user",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "fromFloat",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "balance",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "CopierSet",
  "inputs": [
   {
    "name": "copier",
    "type": "address",
    "indexed": false,
    "internalType": "address"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "CopyDone",
  "inputs": [
   {
    "name": "followId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "eventKey",
    "type": "bytes32",
    "indexed": true,
    "internalType": "bytes32"
   },
   {
    "name": "owner",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "status",
    "type": "uint8",
    "indexed": false,
    "internalType": "uint8"
   },
   {
    "name": "reason",
    "type": "uint8",
    "indexed": false,
    "internalType": "uint8"
   },
   {
    "name": "tokenId",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "spent",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "got",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "FollowSaved",
  "inputs": [
   {
    "name": "followId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "owner",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "leader",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "seq",
    "type": "uint64",
    "indexed": false,
    "internalType": "uint64"
   },
   {
    "name": "follow",
    "type": "tuple",
    "indexed": false,
    "internalType": "struct FollowView",
    "components": [
     {
      "name": "version",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "action",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "status",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "side",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "payout",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "slippageBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "shareBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "maxPerDay",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "interval",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "expiresAt",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "sourceChainId",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "leader",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "pool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "cap0",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "cap1",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "dayCap0",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "dayCap1",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "protect",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "belowTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "aboveTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "minValue0",
      "type": "uint128",
      "internalType": "uint128"
     }
    ]
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "PausedSet",
  "inputs": [
   {
    "name": "paused",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   }
  ],
  "anonymous": false
 },
 {
  "type": "error",
  "name": "BadRule",
  "inputs": [
   {
    "name": "code",
    "type": "uint8",
    "internalType": "uint8"
   }
  ]
 },
 {
  "type": "error",
  "name": "InsufficientBudget",
  "inputs": []
 },
 {
  "type": "error",
  "name": "Locked",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NoFill",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NotOwner",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NotPoolManager",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NotProxy",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NotSelf",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NothingToCover",
  "inputs": []
 },
 {
  "type": "error",
  "name": "TooMany",
  "inputs": []
 },
 {
  "type": "error",
  "name": "TransferFailed",
  "inputs": []
 },
 {
  "type": "event",
  "name": "CopyOpened",
  "inputs": [
   {
    "name": "followId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "leaderTokenId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "tokenId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "error",
  "name": "NoLiquidity",
  "inputs": []
 }
] as const;
