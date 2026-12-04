// Generated from contracts/out (forge build). Regenerate after any contract change:
// python3 packages/shared/scripts/abis.py
export const copierAbi = [
 {
  "type": "constructor",
  "inputs": [
   {
    "name": "chainIds_",
    "type": "uint256[]",
    "internalType": "uint256[]"
   },
   {
    "name": "chains_",
    "type": "tuple[]",
    "internalType": "struct Copier.Chain[]",
    "components": [
     {
      "name": "copyExecutor",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "posm",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "poolManager",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "router",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "usdc",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "weth",
      "type": "address",
      "internalType": "address"
     }
    ]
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
  "name": "MAX_FOLLOWERS",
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
  "name": "MAX_LIFTS_PER_TICK",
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
  "name": "MAX_QUEUE_AGE",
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
  "name": "MAX_RELISTS_PER_REACTION",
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
  "name": "MAX_RELISTS_PER_TICK",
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
  "name": "MAX_VISITS_PER_REACTION",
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
  "name": "addChain",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "c",
    "type": "tuple",
    "internalType": "struct Copier.Chain",
    "components": [
     {
      "name": "copyExecutor",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "posm",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "poolManager",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "router",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "usdc",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "weth",
      "type": "address",
      "internalType": "address"
     }
    ]
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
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
  "name": "cappedHead",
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
    "name": "copyExecutor",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "posm",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "poolManager",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "router",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "usdc",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "weth",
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
  "name": "cronOn",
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
  "name": "dailyCap",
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
  "name": "dailyTotal",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint32",
    "internalType": "uint32"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "follow",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "followId",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "tuple",
    "internalType": "struct Copier.Mirror",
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
      "name": "listed",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "waiting",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "expiresAt",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "leader",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "chainId",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "sourceChainId",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "seq",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "listedAt",
      "type": "uint64",
      "internalType": "uint64"
     },
     {
      "name": "followId",
      "type": "uint256",
      "internalType": "uint256"
     }
    ]
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "followersOf",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "leader",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "action",
    "type": "uint8",
    "internalType": "uint8"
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
  "name": "fuelFloor",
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
  "name": "leaders",
  "inputs": [
   {
    "name": "",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "who",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "chainId",
    "type": "uint64",
    "internalType": "uint64"
   },
   {
    "name": "lpOn",
    "type": "bool",
    "internalType": "bool"
   },
   {
    "name": "swapsOn",
    "type": "bool",
    "internalType": "bool"
   },
   {
    "name": "capped",
    "type": "bool",
    "internalType": "bool"
   },
   {
    "name": "closeOn",
    "type": "bool",
    "internalType": "bool"
   },
   {
    "name": "day",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "count",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "closeDay",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "closes",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "legs",
    "type": "tuple",
    "internalType": "struct Copier.Legs",
    "components": [
     {
      "name": "txHash",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "outToken",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "done",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "inToken",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "outAmount",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "inAmount",
      "type": "uint256",
      "internalType": "uint256"
     }
    ]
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
  "name": "queueHead",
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
  "name": "queued",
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
  "name": "relistHead",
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
  "name": "setLimits",
  "inputs": [
   {
    "name": "dailyCap_",
    "type": "uint16",
    "internalType": "uint16"
   },
   {
    "name": "dailyTotal_",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "fuelFloor_",
    "type": "uint256",
    "internalType": "uint256"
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
  "name": "totalCount",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint32",
    "internalType": "uint32"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "totalDay",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint32",
    "internalType": "uint32"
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
  "name": "Ambiguous",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "leader",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "txHash",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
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
  "name": "CopyHeld",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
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
  "name": "CopyQueued",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "leader",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "eventKey",
    "type": "bytes32",
    "indexed": true,
    "internalType": "bytes32"
   },
   {
    "name": "left",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "CopySent",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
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
    "name": "action",
    "type": "uint8",
    "indexed": false,
    "internalType": "uint8"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "FollowMirrored",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "followId",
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
    "name": "listed",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "FuelLow",
  "inputs": [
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
  "name": "LeaderCapped",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "leader",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "day",
    "type": "uint32",
    "indexed": false,
    "internalType": "uint32"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "LeaderWatched",
  "inputs": [
   {
    "name": "chainId",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "leader",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "positions",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   },
   {
    "name": "swaps",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "QueueDropped",
  "inputs": [
   {
    "name": "chainId",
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
    "name": "left",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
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
