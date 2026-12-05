// Generated from contracts/out (forge build). Regenerate after any contract change:
// python3 packages/shared/scripts/abis.py
export const hedgeExecutorAbi = [
 {
  "type": "constructor",
  "inputs": [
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
    "name": "factory_",
    "type": "address",
    "internalType": "contract HyperAccountFactory"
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
  "name": "accountOf",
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
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "admin",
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
  "name": "closeHedge",
  "inputs": [
   {
    "name": "id",
    "type": "uint256",
    "internalType": "uint256"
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
  "name": "createHedge",
  "inputs": [
   {
    "name": "h",
    "type": "tuple",
    "internalType": "struct HedgeExecutor.HedgeInput",
    "components": [
     {
      "name": "asset",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "tokenDecimals",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "hedgeToken0",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "ratioBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "slippageBps",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "band",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "liquidity",
      "type": "uint128",
      "internalType": "uint128"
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
      "name": "tokenId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "maxSz",
      "type": "uint64",
      "internalType": "uint64"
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
      "name": "tick",
      "type": "int24",
      "internalType": "int24"
     }
    ]
   }
  ],
  "outputs": [
   {
    "name": "id",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "payable"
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
    "name": "",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "",
    "type": "int24",
    "internalType": "int24"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "factory",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "contract HyperAccountFactory"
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
  "name": "hedgeIdOf",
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
  "name": "hedgeStep",
  "inputs": [
   {
    "name": "id",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "tick",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "requestId",
    "type": "uint64",
    "internalType": "uint64"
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
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "minBond",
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
  "name": "nextId",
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
  "name": "openAccount",
  "inputs": [
   {
    "name": "asset",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "cap",
    "type": "uint64",
    "internalType": "uint64"
   }
  ],
  "outputs": [
   {
    "name": "account",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "nonpayable"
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
  "name": "ownerOf",
  "inputs": [
   {
    "name": "",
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
  "name": "paramsOf",
  "inputs": [
   {
    "name": "id",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [
   {
    "name": "account",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "asset",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "ratioBps",
    "type": "uint16",
    "internalType": "uint16"
   },
   {
    "name": "slippageBps",
    "type": "uint16",
    "internalType": "uint16"
   },
   {
    "name": "band",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "liquidity",
    "type": "uint128",
    "internalType": "uint128"
   },
   {
    "name": "maxSz",
    "type": "uint64",
    "internalType": "uint64"
   },
   {
    "name": "hedged",
    "type": "uint64",
    "internalType": "uint64"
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
  "name": "renew",
  "inputs": [
   {
    "name": "id",
    "type": "uint256",
    "internalType": "uint256"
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
  "name": "resync",
  "inputs": [
   {
    "name": "id",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "seq",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint64",
    "internalType": "uint64"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "setActive",
  "inputs": [
   {
    "name": "id",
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
  "name": "setMinBond",
  "inputs": [
   {
    "name": "wei_",
    "type": "uint256",
    "internalType": "uint256"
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
    "name": "p",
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
    "name": "w",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "stateOf",
  "inputs": [
   {
    "name": "id",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [
   {
    "name": "status",
    "type": "uint8",
    "internalType": "uint8"
   },
   {
    "name": "version",
    "type": "uint32",
    "internalType": "uint32"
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
    "name": "ref",
    "type": "int24",
    "internalType": "int24"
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
    "name": "lastAt",
    "type": "uint48",
    "internalType": "uint48"
   },
   {
    "name": "expiresAt",
    "type": "uint48",
    "internalType": "uint48"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "targetSize",
  "inputs": [
   {
    "name": "id",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "tick",
    "type": "int24",
    "internalType": "int24"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "uint64",
    "internalType": "uint64"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "tokenHeld",
  "inputs": [
   {
    "name": "liquidity",
    "type": "uint128",
    "internalType": "uint128"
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
    "name": "tick",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "token0",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "pure"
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
  "name": "updateHedge",
  "inputs": [
   {
    "name": "id",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "liquidity",
    "type": "uint128",
    "internalType": "uint128"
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
    "name": "tokenId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "tick",
    "type": "int24",
    "internalType": "int24"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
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
  "type": "event",
  "name": "AccountOpened",
  "inputs": [
   {
    "name": "owner",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "account",
    "type": "address",
    "indexed": false,
    "internalType": "address"
   }
  ],
  "anonymous": false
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
  "name": "Hedged",
  "inputs": [
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "tick",
    "type": "int24",
    "indexed": false,
    "internalType": "int24"
   },
   {
    "name": "before",
    "type": "int64",
    "indexed": false,
    "internalType": "int64"
   },
   {
    "name": "target",
    "type": "int64",
    "indexed": false,
    "internalType": "int64"
   },
   {
    "name": "isBuy",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   },
   {
    "name": "sz",
    "type": "uint64",
    "indexed": false,
    "internalType": "uint64"
   },
   {
    "name": "limitPx",
    "type": "uint64",
    "indexed": false,
    "internalType": "uint64"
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
  "type": "error",
  "name": "BadHedge",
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
  "name": "NoAccount",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NotAdmin",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NotProxy",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NotRuleOwner",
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
  "name": "PrecompileFailed",
  "inputs": [
   {
    "name": "precompile",
    "type": "address",
    "internalType": "address"
   }
  ]
 },
 {
  "type": "error",
  "name": "TransferFailed",
  "inputs": []
 }
] as const;
