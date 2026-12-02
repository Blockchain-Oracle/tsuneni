// Generated from contracts/out (forge build). Regenerate after any contract change:
// python3 packages/shared/scripts/abis.py
export const watcherAbi = [
 {
  "type": "constructor",
  "inputs": [
   {
    "name": "chainIds_",
    "type": "uint256[]",
    "internalType": "uint256[]"
   },
   {
    "name": "executors_",
    "type": "address[]",
    "internalType": "address[]"
   },
   {
    "name": "poolManagers_",
    "type": "address[]",
    "internalType": "address[]"
   },
   {
    "name": "guardPools_",
    "type": "bool",
    "internalType": "bool"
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
  "name": "MAX_BACKOFF_SHIFT",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint8",
    "internalType": "uint8"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "MAX_RULES_PER_POOL",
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
  "name": "MAX_SENDS_PER_REACTION",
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
  "name": "_SERVICE_PROVIDER",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "contract IPayable"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "ackTimeoutBlocks",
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
  "name": "addChain",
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
   },
   {
    "name": "poolManager",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "allowPool",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "poolId",
    "type": "bytes32",
    "internalType": "bytes32"
   },
   {
    "name": "allowed",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "allowedPool",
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
  "name": "budgets",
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
  "name": "chainList",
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
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "chains",
  "inputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [
   {
    "name": "executor",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "poolManager",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "view"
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
  "name": "fastCronOn",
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
  "name": "gasFor",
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
    "type": "uint64",
    "internalType": "uint64"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "guardPools",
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
  "name": "inFlightRules",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "bytes32[]",
    "internalType": "bytes32[]"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "lastRequestId",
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
  "name": "maxAttempts",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint8",
    "internalType": "uint8"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "minBudget",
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
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "minGapBlocks",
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
    "name": "amount_",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "poolKey",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "poolId",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "stateMutability": "pure"
 },
 {
  "type": "function",
  "name": "poolRules",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "poolId",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bytes32[]",
    "internalType": "bytes32[]"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "pools",
  "inputs": [
   {
    "name": "",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "triggerRefs",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "actionRefs",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "trailing",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "lastTick",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "known",
    "type": "bool",
    "internalType": "bool"
   },
   {
    "name": "bandValid",
    "type": "bool",
    "internalType": "bool"
   },
   {
    "name": "bandLo",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "bandHi",
    "type": "int24",
    "internalType": "int24"
   },
   {
    "name": "nextDue",
    "type": "uint48",
    "internalType": "uint48"
   },
   {
    "name": "waiting",
    "type": "uint32",
    "internalType": "uint32"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "positionLock",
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
    "type": "uint64",
    "internalType": "uint64"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "react",
  "inputs": [
   {
    "name": "log",
    "type": "tuple",
    "internalType": "struct IReactive.LogRecord",
    "components": [
     {
      "name": "chainId",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "contractAddress",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "topic0",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "topic1",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "topic2",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "topic3",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "data",
      "type": "bytes",
      "internalType": "bytes"
     },
     {
      "name": "blockNumber",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "opCode",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "blockHash",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "txHash",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "logIndex",
      "type": "uint256",
      "internalType": "uint256"
     }
    ]
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "resetRule",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "ruleId",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "rule",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "ruleId",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "tuple",
    "internalType": "struct Watcher.Mirror",
    "components": [
     {
      "name": "owner",
      "type": "address",
      "internalType": "address"
     },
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
      "name": "attempts",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "failures",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "listed",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "actionRef",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "scheduled",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "maxPerDay",
      "type": "uint16",
      "internalType": "uint16"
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
      "name": "best",
      "type": "int24",
      "internalType": "int24"
     },
     {
      "name": "bestSet",
      "type": "bool",
      "internalType": "bool"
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
      "name": "seq",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "inFlight",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "sentAt",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "timedOut",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "chainId",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "ruleId",
      "type": "uint256",
      "internalType": "uint256"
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
      "name": "targetPool",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "targetChainId",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "targetRef",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "wait",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "crossedAt",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "crossTick",
      "type": "int24",
      "internalType": "int24"
     }
    ]
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "scheduleCron",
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
  "name": "scheduledRules",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "bytes32[]",
    "internalType": "bytes32[]"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "setGas",
  "inputs": [
   {
    "name": "action",
    "type": "uint8",
    "internalType": "uint8"
   },
   {
    "name": "gas_",
    "type": "uint64",
    "internalType": "uint64"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "setMinBudget",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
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
  "name": "setScheduleCron",
  "inputs": [
   {
    "name": "topic",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "setTimeouts",
  "inputs": [
   {
    "name": "ackTimeoutBlocks_",
    "type": "uint64",
    "internalType": "uint64"
   },
   {
    "name": "minGapBlocks_",
    "type": "uint64",
    "internalType": "uint64"
   },
   {
    "name": "maxAttempts_",
    "type": "uint8",
    "internalType": "uint8"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "slowCronOn",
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
  "name": "waitCronOn",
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
  "name": "waitingRules",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "bytes32[]",
    "internalType": "bytes32[]"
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
    "internalType": "address payable"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "event",
  "name": "AckSeen",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "requestId",
    "type": "uint64",
    "indexed": true,
    "internalType": "uint64"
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
    "name": "late",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Callback",
  "inputs": [
   {
    "name": "chainId_",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "contract_",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "gasLimit_",
    "type": "uint64",
    "indexed": true,
    "internalType": "uint64"
   },
   {
    "name": "payload_",
    "type": "bytes",
    "indexed": false,
    "internalType": "bytes"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "PoolNotListed",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "poolId",
    "type": "bytes32",
    "indexed": true,
    "internalType": "bytes32"
   },
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "PoolWatched",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "poolId",
    "type": "bytes32",
    "indexed": true,
    "internalType": "bytes32"
   },
   {
    "name": "watched",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Requested",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "requestId",
    "type": "uint64",
    "indexed": true,
    "internalType": "uint64"
   },
   {
    "name": "tokenId",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "tick",
    "type": "int24",
    "indexed": false,
    "internalType": "int24"
   },
   {
    "name": "crossedAt",
    "type": "uint48",
    "indexed": false,
    "internalType": "uint48"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "RuleExpired",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "RuleMirrored",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "version",
    "type": "uint32",
    "indexed": false,
    "internalType": "uint32"
   },
   {
    "name": "status",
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
  "name": "TimedOut",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "ruleId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "requestId",
    "type": "uint64",
    "indexed": true,
    "internalType": "uint64"
   },
   {
    "name": "attempts",
    "type": "uint8",
    "indexed": false,
    "internalType": "uint8"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "WaitCleared",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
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
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Waiting",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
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
    "name": "dueAt",
    "type": "uint48",
    "indexed": false,
    "internalType": "uint48"
   }
  ],
  "anonymous": false
 },
 {
  "type": "error",
  "name": "BadChain",
  "inputs": []
 },
 {
  "type": "error",
  "name": "InsufficientFunds",
  "inputs": [
   {
    "name": "required_",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "available_",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "NotAuthorized",
  "inputs": [
   {
    "name": "sender_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "provider_",
    "type": "address",
    "internalType": "address"
   }
  ]
 },
 {
  "type": "error",
  "name": "NotOwner",
  "inputs": []
 },
 {
  "type": "error",
  "name": "TransferFailed",
  "inputs": []
 }
] as const;
