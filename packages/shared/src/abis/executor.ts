// Generated from contracts/out (forge build): the Executor's ABI plus its libraries' events. Regenerate after any
// contract change: python3 packages/shared/scripts/abis.py
export const executorAbi = [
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
    "name": "watcher_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "guardian_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "spokePool_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "v3Npm_",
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
  "name": "act",
  "inputs": [
   {
    "name": "ruleId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "tick",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "aux",
    "type": "int24",
    "internalType": "int24"
   }
  ],
  "outputs": [
   {
    "name": "status",
    "type": "uint8",
    "internalType": "uint8"
   },
   {
    "name": "reason",
    "type": "uint8",
    "internalType": "uint8"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "actNow",
  "inputs": [
   {
    "name": "ruleId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "force",
    "type": "bool",
    "internalType": "bool"
   },
   {
    "name": "expectedTick",
    "type": "int24",
    "internalType": "int24"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "budget",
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
  "name": "claim",
  "inputs": [
   {
    "name": "token",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "to",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "claimable",
  "inputs": [
   {
    "name": "user",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "token",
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
  "name": "closePosition",
  "inputs": [
   {
    "name": "tokenId",
    "type": "uint256",
    "internalType": "uint256"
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
    "name": "expectedTick",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "maxDrift",
    "type": "int24",
    "internalType": "int24"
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
  "name": "createFor",
  "inputs": [
   {
    "name": "owner_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "inputs",
    "type": "tuple[]",
    "internalType": "struct RuleInput[]",
    "components": [
     {
      "name": "trigger",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "action",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "payout",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "options",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "slippageBps",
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
      "name": "below",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "above",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "trail",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "buffer",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "tokenId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "orderPool",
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
      "name": "tokenIn",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "amount",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "limit",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "minFees",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "nextIndex",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "destChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "moveId",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "maxFeeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "targetBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "driftBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "wait",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxGasPrice",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "shareBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "feeEdgeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "agreeTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "checkKey",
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
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "createRules",
  "inputs": [
   {
    "name": "inputs",
    "type": "tuple[]",
    "internalType": "struct RuleInput[]",
    "components": [
     {
      "name": "trigger",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "action",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "payout",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "options",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "slippageBps",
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
      "name": "below",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "above",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "trail",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "buffer",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "tokenId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "orderPool",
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
      "name": "tokenIn",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "amount",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "limit",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "minFees",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "nextIndex",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "destChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "moveId",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "maxFeeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "targetBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "driftBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "wait",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxGasPrice",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "shareBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "feeEdgeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "agreeTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "checkKey",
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
     }
    ]
   },
   {
    "name": "p",
    "type": "tuple",
    "internalType": "struct Permits",
    "components": [
     {
      "name": "nftDeadline",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "nftNonce",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "nftSig",
      "type": "bytes",
      "internalType": "bytes"
     },
     {
      "name": "batch",
      "type": "tuple",
      "internalType": "struct IAllowanceTransfer.PermitBatch",
      "components": [
       {
        "name": "details",
        "type": "tuple[]",
        "internalType": "struct IAllowanceTransfer.PermitDetails[]",
        "components": [
         {
          "name": "token",
          "type": "address",
          "internalType": "address"
         },
         {
          "name": "amount",
          "type": "uint160",
          "internalType": "uint160"
         },
         {
          "name": "expiration",
          "type": "uint48",
          "internalType": "uint48"
         },
         {
          "name": "nonce",
          "type": "uint48",
          "internalType": "uint48"
         }
        ]
       },
       {
        "name": "spender",
        "type": "address",
        "internalType": "address"
       },
       {
        "name": "sigDeadline",
        "type": "uint256",
        "internalType": "uint256"
       }
      ]
     },
     {
      "name": "batchSig",
      "type": "bytes",
      "internalType": "bytes"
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
  "name": "deleteRules",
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
  "name": "execute",
  "inputs": [
   {
    "name": "rvmId",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "requestId",
    "type": "uint64",
    "internalType": "uint64"
   },
   {
    "name": "ruleId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "version",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "tokenId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "triggerTick",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "actionTick",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "bestTick",
    "type": "int24",
    "internalType": "int24"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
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
  "name": "getRule",
  "inputs": [
   {
    "name": "ruleId",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [
   {
    "name": "owner_",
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
    "name": "rule",
    "type": "tuple",
    "internalType": "struct RuleView",
    "components": [
     {
      "name": "version",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "trigger",
      "type": "uint8",
      "internalType": "uint8"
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
      "name": "payout",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "options",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "slippageBps",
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
      "name": "lastAt",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "expiresAt",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "lower",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "upper",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "below",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "above",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "trail",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "buffer",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "ref",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "triggerTick",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "actionTick",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "targetTick",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "tokenId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "actionPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "next",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "tokenIn",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "amount",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "limit",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "spent",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "minFees",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "destChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "targetPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "moveId",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "maxFeeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "targetBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "driftBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "spent1",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "wait",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxGasPrice",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "shareBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "feeEdgeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "agreeTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "checkPool",
      "type": "bytes32",
      "internalType": "bytes32"
     }
    ]
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "handleV3AcrossMessage",
  "inputs": [
   {
    "name": "tokenSent",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "message",
    "type": "bytes",
    "internalType": "bytes"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "leave",
  "inputs": [
   {
    "name": "to",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "moveFromV3",
  "inputs": [
   {
    "name": "v3TokenId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "min0",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "min1",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "o",
    "type": "tuple",
    "internalType": "struct OpenInput",
    "components": [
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
      "name": "lower",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "upper",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "amount0",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "amount1",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "swap",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "slippageBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "expectedTick",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     }
    ]
   },
   {
    "name": "inputs",
    "type": "tuple[]",
    "internalType": "struct RuleInput[]",
    "components": [
     {
      "name": "trigger",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "action",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "payout",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "options",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "slippageBps",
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
      "name": "below",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "above",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "trail",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "buffer",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "tokenId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "orderPool",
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
      "name": "tokenIn",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "amount",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "limit",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "minFees",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "nextIndex",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "destChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "moveId",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "maxFeeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "targetBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "driftBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "wait",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxGasPrice",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "shareBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "feeEdgeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "agreeTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "checkKey",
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
     }
    ]
   },
   {
    "name": "p",
    "type": "tuple",
    "internalType": "struct Permits",
    "components": [
     {
      "name": "nftDeadline",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "nftNonce",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "nftSig",
      "type": "bytes",
      "internalType": "bytes"
     },
     {
      "name": "batch",
      "type": "tuple",
      "internalType": "struct IAllowanceTransfer.PermitBatch",
      "components": [
       {
        "name": "details",
        "type": "tuple[]",
        "internalType": "struct IAllowanceTransfer.PermitDetails[]",
        "components": [
         {
          "name": "token",
          "type": "address",
          "internalType": "address"
         },
         {
          "name": "amount",
          "type": "uint160",
          "internalType": "uint160"
         },
         {
          "name": "expiration",
          "type": "uint48",
          "internalType": "uint48"
         },
         {
          "name": "nonce",
          "type": "uint48",
          "internalType": "uint48"
         }
        ]
       },
       {
        "name": "spender",
        "type": "address",
        "internalType": "address"
       },
       {
        "name": "sigDeadline",
        "type": "uint256",
        "internalType": "uint256"
       }
      ]
     },
     {
      "name": "batchSig",
      "type": "bytes",
      "internalType": "bytes"
     }
    ]
   }
  ],
  "outputs": [
   {
    "name": "tokenId",
    "type": "uint256",
    "internalType": "uint256"
   },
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
  "name": "moveOf",
  "inputs": [
   {
    "name": "moveId",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "owner_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "state",
    "type": "uint8",
    "internalType": "uint8"
   },
   {
    "name": "token",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "minAmount",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "pool",
    "type": "bytes32",
    "internalType": "bytes32"
   },
   {
    "name": "rules",
    "type": "uint256[]",
    "internalType": "uint256[]"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "moveRange",
  "inputs": [
   {
    "name": "tokenId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "lower",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "upper",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "swap",
    "type": "bool",
    "internalType": "bool"
   },
   {
    "name": "slippageBps",
    "type": "uint16",
    "internalType": "uint16"
   },
   {
    "name": "expectedTick",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "maxDrift",
    "type": "int24",
    "internalType": "int24"
   }
  ],
  "outputs": [
   {
    "name": "newTokenId",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "moveRules",
  "inputs": [
   {
    "name": "fromTokenId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "toTokenId",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "nextRuleId",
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
  "name": "notifyBurn",
  "inputs": [
   {
    "name": "tokenId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "",
    "type": "uint256",
    "internalType": "PositionInfo"
   },
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "",
    "type": "int256",
    "internalType": "BalanceDelta"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "notifyModifyLiquidity",
  "inputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "",
    "type": "int256",
    "internalType": "int256"
   },
   {
    "name": "",
    "type": "int256",
    "internalType": "BalanceDelta"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "notifySubscribe",
  "inputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "",
    "type": "bytes",
    "internalType": "bytes"
   }
  ],
  "outputs": [],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "notifyUnsubscribe",
  "inputs": [
   {
    "name": "tokenId",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "openArrival",
  "inputs": [
   {
    "name": "moveId",
    "type": "bytes32",
    "internalType": "bytes32"
   },
   {
    "name": "owner_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "token",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "seen",
    "type": "int24",
    "internalType": "int24"
   }
  ],
  "outputs": [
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
  "name": "openWithRules",
  "inputs": [
   {
    "name": "o",
    "type": "tuple",
    "internalType": "struct OpenInput",
    "components": [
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
      "name": "lower",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "upper",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "amount0",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "amount1",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "swap",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "slippageBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "expectedTick",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     }
    ]
   },
   {
    "name": "inputs",
    "type": "tuple[]",
    "internalType": "struct RuleInput[]",
    "components": [
     {
      "name": "trigger",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "action",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "payout",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "options",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "slippageBps",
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
      "name": "below",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "above",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "trail",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "buffer",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "tokenId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "orderPool",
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
      "name": "tokenIn",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "amount",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "limit",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "minFees",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "nextIndex",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "destChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "moveId",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "maxFeeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "targetBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "driftBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "wait",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxGasPrice",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "shareBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "feeEdgeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "agreeTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "checkKey",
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
     }
    ]
   },
   {
    "name": "p",
    "type": "tuple",
    "internalType": "struct Permits",
    "components": [
     {
      "name": "nftDeadline",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "nftNonce",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "nftSig",
      "type": "bytes",
      "internalType": "bytes"
     },
     {
      "name": "batch",
      "type": "tuple",
      "internalType": "struct IAllowanceTransfer.PermitBatch",
      "components": [
       {
        "name": "details",
        "type": "tuple[]",
        "internalType": "struct IAllowanceTransfer.PermitDetails[]",
        "components": [
         {
          "name": "token",
          "type": "address",
          "internalType": "address"
         },
         {
          "name": "amount",
          "type": "uint160",
          "internalType": "uint160"
         },
         {
          "name": "expiration",
          "type": "uint48",
          "internalType": "uint48"
         },
         {
          "name": "nonce",
          "type": "uint48",
          "internalType": "uint48"
         }
        ]
       },
       {
        "name": "spender",
        "type": "address",
        "internalType": "address"
       },
       {
        "name": "sigDeadline",
        "type": "uint256",
        "internalType": "uint256"
       }
      ]
     },
     {
      "name": "batchSig",
      "type": "bytes",
      "internalType": "bytes"
     }
    ]
   }
  ],
  "outputs": [
   {
    "name": "tokenId",
    "type": "uint256",
    "internalType": "uint256"
   },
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
  "name": "owed",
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
  "name": "peer",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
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
  "name": "reannounce",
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
  "name": "registerMove",
  "inputs": [
   {
    "name": "moveId",
    "type": "bytes32",
    "internalType": "bytes32"
   },
   {
    "name": "m",
    "type": "tuple",
    "internalType": "struct MoveInput",
    "components": [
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
      "name": "width",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "token",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "minAmount",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "expiresAt",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "options",
      "type": "uint8",
      "internalType": "uint8"
     }
    ]
   },
   {
    "name": "inputs",
    "type": "tuple[]",
    "internalType": "struct RuleInput[]",
    "components": [
     {
      "name": "trigger",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "action",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "payout",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "options",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "slippageBps",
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
      "name": "below",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "above",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "trail",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "buffer",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "tokenId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "orderPool",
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
      "name": "tokenIn",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "amount",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "limit",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "minFees",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "nextIndex",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "destChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "moveId",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "maxFeeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "targetBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "driftBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "wait",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxGasPrice",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "shareBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "feeEdgeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "agreeTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "checkKey",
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
     }
    ]
   },
   {
    "name": "p",
    "type": "tuple",
    "internalType": "struct Permits",
    "components": [
     {
      "name": "nftDeadline",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "nftNonce",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "nftSig",
      "type": "bytes",
      "internalType": "bytes"
     },
     {
      "name": "batch",
      "type": "tuple",
      "internalType": "struct IAllowanceTransfer.PermitBatch",
      "components": [
       {
        "name": "details",
        "type": "tuple[]",
        "internalType": "struct IAllowanceTransfer.PermitDetails[]",
        "components": [
         {
          "name": "token",
          "type": "address",
          "internalType": "address"
         },
         {
          "name": "amount",
          "type": "uint160",
          "internalType": "uint160"
         },
         {
          "name": "expiration",
          "type": "uint48",
          "internalType": "uint48"
         },
         {
          "name": "nonce",
          "type": "uint48",
          "internalType": "uint48"
         }
        ]
       },
       {
        "name": "spender",
        "type": "address",
        "internalType": "address"
       },
       {
        "name": "sigDeadline",
        "type": "uint256",
        "internalType": "uint256"
       }
      ]
     },
     {
      "name": "batchSig",
      "type": "bytes",
      "internalType": "bytes"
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
  "name": "renewExpiry",
  "inputs": [
   {
    "name": "ids",
    "type": "uint256[]",
    "internalType": "uint256[]"
   },
   {
    "name": "expiresAt",
    "type": "uint48",
    "internalType": "uint48"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "renewRules",
  "inputs": [
   {
    "name": "ids",
    "type": "uint256[]",
    "internalType": "uint256[]"
   },
   {
    "name": "expiresAt",
    "type": "uint48",
    "internalType": "uint48"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "replaceRules",
  "inputs": [
   {
    "name": "oldIds",
    "type": "uint256[]",
    "internalType": "uint256[]"
   },
   {
    "name": "inputs",
    "type": "tuple[]",
    "internalType": "struct RuleInput[]",
    "components": [
     {
      "name": "trigger",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "action",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "payout",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "options",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "slippageBps",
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
      "name": "below",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "above",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "trail",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "buffer",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "tokenId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "orderPool",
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
      "name": "tokenIn",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "amount",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "limit",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "minFees",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "nextIndex",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "destChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "moveId",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "maxFeeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "targetBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "driftBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "wait",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxGasPrice",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "shareBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "feeEdgeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "agreeTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "checkKey",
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
  "name": "route",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "token",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "tuple",
    "internalType": "struct BridgeRoute",
    "components": [
     {
      "name": "outToken",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "min",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "max",
      "type": "uint128",
      "internalType": "uint128"
     }
    ]
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "rulesOf",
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
  "name": "rulesOn",
  "inputs": [
   {
    "name": "tokenId",
    "type": "uint256",
    "internalType": "uint256"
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
  "name": "seenRequest",
  "inputs": [
   {
    "name": "requestId",
    "type": "uint64",
    "internalType": "uint64"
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
  "name": "setCopyExecutor",
  "inputs": [
   {
    "name": "copyExecutor_",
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
  "name": "setPeer",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "executor",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "setRoute",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "token",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "outToken",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "min",
    "type": "uint128",
    "internalType": "uint128"
   },
   {
    "name": "max",
    "type": "uint128",
    "internalType": "uint128"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "setRuleActive",
  "inputs": [
   {
    "name": "ruleId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "active",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "setWatcher",
  "inputs": [
   {
    "name": "watcher_",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "spokePool",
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
  "name": "stopPosition",
  "inputs": [
   {
    "name": "tokenId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "reason",
    "type": "uint8",
    "internalType": "uint8"
   },
   {
    "name": "onlyFormer",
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
  "name": "topUpFor",
  "inputs": [
   {
    "name": "user",
    "type": "address",
    "internalType": "address"
   }
  ],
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
  "name": "updateRule",
  "inputs": [
   {
    "name": "ruleId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "input",
    "type": "tuple",
    "internalType": "struct RuleInput",
    "components": [
     {
      "name": "trigger",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "action",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "payout",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "options",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "slippageBps",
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
      "name": "below",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "above",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "trail",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "buffer",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "tokenId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "orderPool",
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
      "name": "tokenIn",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "amount",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "limit",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "minFees",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "nextIndex",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "destChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "moveId",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "maxFeeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "targetBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "driftBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "wait",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxGasPrice",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "shareBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "feeEdgeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "agreeTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "checkKey",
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
     }
    ]
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "v3Npm",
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
  "name": "watcher",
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
  "name": "withdraw",
  "inputs": [
   {
    "name": "amount",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "to",
    "type": "address",
    "internalType": "address"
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
    "internalType": "address"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "event",
  "name": "Ack",
  "inputs": [
   {
    "name": "requestId",
    "type": "uint64",
    "indexed": true,
    "internalType": "uint64"
   },
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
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
   }
  ],
  "anonymous": false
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
    "name": "requestId",
    "type": "uint64",
    "indexed": false,
    "internalType": "uint64"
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
  "name": "Claimed",
  "inputs": [
   {
    "name": "user",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "token",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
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
  "type": "event",
  "name": "WatcherSet",
  "inputs": [
   {
    "name": "watcher",
    "type": "address",
    "indexed": false,
    "internalType": "address"
   }
  ],
  "anonymous": false
 },
 {
  "type": "error",
  "name": "BadValue",
  "inputs": []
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
  "name": "NotGuardian",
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
  "name": "NotSpokePool",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NothingToCover",
  "inputs": []
 },
 {
  "type": "error",
  "name": "TransferFailed",
  "inputs": []
 },
 {
  "type": "event",
  "name": "Lineage",
  "inputs": [
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "oldTokenId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "newTokenId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "NextActivated",
  "inputs": [
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "nextRuleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "RuleSaved",
  "inputs": [
   {
    "name": "ruleId",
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
    "name": "triggerPool",
    "type": "bytes32",
    "indexed": true,
    "internalType": "bytes32"
   },
   {
    "name": "seq",
    "type": "uint64",
    "indexed": false,
    "internalType": "uint64"
   },
   {
    "name": "rule",
    "type": "tuple",
    "indexed": false,
    "internalType": "struct RuleView",
    "components": [
     {
      "name": "version",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "trigger",
      "type": "uint8",
      "internalType": "uint8"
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
      "name": "payout",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "options",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "slippageBps",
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
      "name": "lastAt",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "expiresAt",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "lower",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "upper",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "below",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "above",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "trail",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "buffer",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "maxDrift",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "ref",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "triggerTick",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "actionTick",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "targetTick",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "tokenId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "triggerPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "actionPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "next",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "tokenIn",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "amount",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "limit",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "spent",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "minFees",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "destChainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "targetPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "moveId",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "maxFeeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "targetBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "driftBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "spent1",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "wait",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxGasPrice",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "shareBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "feeEdgeBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "agreeTicks",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "checkPool",
      "type": "bytes32",
      "internalType": "bytes32"
     }
    ]
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Stopped",
  "inputs": [
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "reason",
    "type": "uint8",
    "indexed": false,
    "internalType": "uint8"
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
  "name": "NotPositionOwner",
  "inputs": []
 },
 {
  "type": "error",
  "name": "TooMany",
  "inputs": []
 },
 {
  "type": "event",
  "name": "Kept",
  "inputs": [
   {
    "name": "user",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "token",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Returned",
  "inputs": [
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "user",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "amount0",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "amount1",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Swapped",
  "inputs": [
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "zeroForOne",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   },
   {
    "name": "amountIn",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "amountOut",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "error",
  "name": "Drift",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NoFill",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NoLiquidity",
  "inputs": []
 },
 {
  "type": "event",
  "name": "Arrived",
  "inputs": [
   {
    "name": "moveId",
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
    "name": "token",
    "type": "address",
    "indexed": false,
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "tokenId",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "opened",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   },
   {
    "name": "reason",
    "type": "uint8",
    "indexed": false,
    "internalType": "uint8"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "BridgeSent",
  "inputs": [
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "moveId",
    "type": "bytes32",
    "indexed": true,
    "internalType": "bytes32"
   },
   {
    "name": "depositId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "token",
    "type": "address",
    "indexed": false,
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "outputAmount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "destChainId",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "fillDeadline",
    "type": "uint32",
    "indexed": false,
    "internalType": "uint32"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "MoveRegistered",
  "inputs": [
   {
    "name": "moveId",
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
    "name": "pool",
    "type": "bytes32",
    "indexed": false,
    "internalType": "bytes32"
   },
   {
    "name": "minAmount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "rules",
    "type": "uint256[]",
    "indexed": false,
    "internalType": "uint256[]"
   }
  ],
  "anonymous": false
 }
] as const;
