// Generated from contracts/out (forge build). Regenerate after any contract change:
// python3 packages/shared/scripts/abis.py
export const hyperAccountAbi = [
 {
  "type": "constructor",
  "inputs": [
   {
    "name": "owner_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "operator_",
    "type": "address",
    "internalType": "address"
   },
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
  "stateMutability": "nonpayable"
 },
 {
  "type": "receive",
  "stateMutability": "payable"
 },
 {
  "type": "function",
  "name": "act",
  "inputs": [
   {
    "name": "action",
    "type": "bytes",
    "internalType": "bytes"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "capOf",
  "inputs": [
   {
    "name": "",
    "type": "uint32",
    "internalType": "uint32"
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
  "name": "grewAt",
  "inputs": [
   {
    "name": "",
    "type": "uint32",
    "internalType": "uint32"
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
  "name": "maxDevBps",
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
  "name": "operator",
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
  "name": "operatorOn",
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
  "name": "order",
  "inputs": [
   {
    "name": "asset",
    "type": "uint32",
    "internalType": "uint32"
   },
   {
    "name": "isBuy",
    "type": "bool",
    "internalType": "bool"
   },
   {
    "name": "limitPx",
    "type": "uint64",
    "internalType": "uint64"
   },
   {
    "name": "sz",
    "type": "uint64",
    "internalType": "uint64"
   },
   {
    "name": "reduceOnly",
    "type": "bool",
    "internalType": "bool"
   },
   {
    "name": "cloid",
    "type": "uint128",
    "internalType": "uint128"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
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
  "name": "setCap",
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
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "setMaxDev",
  "inputs": [
   {
    "name": "bps",
    "type": "uint16",
    "internalType": "uint16"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "setOperator",
  "inputs": [
   {
    "name": "on",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "sweep",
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
  "type": "event",
  "name": "Acted",
  "inputs": [
   {
    "name": "action",
    "type": "bytes",
    "indexed": false,
    "internalType": "bytes"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "CapSet",
  "inputs": [
   {
    "name": "asset",
    "type": "uint32",
    "indexed": true,
    "internalType": "uint32"
   },
   {
    "name": "cap",
    "type": "uint64",
    "indexed": false,
    "internalType": "uint64"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "MaxDevSet",
  "inputs": [
   {
    "name": "bps",
    "type": "uint16",
    "indexed": false,
    "internalType": "uint16"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "OperatorSet",
  "inputs": [
   {
    "name": "on",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Ordered",
  "inputs": [
   {
    "name": "asset",
    "type": "uint32",
    "indexed": true,
    "internalType": "uint32"
   },
   {
    "name": "isBuy",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   },
   {
    "name": "limitPx",
    "type": "uint64",
    "indexed": false,
    "internalType": "uint64"
   },
   {
    "name": "sz",
    "type": "uint64",
    "indexed": false,
    "internalType": "uint64"
   },
   {
    "name": "reduceOnly",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   },
   {
    "name": "cloid",
    "type": "uint128",
    "indexed": false,
    "internalType": "uint128"
   }
  ],
  "anonymous": false
 },
 {
  "type": "error",
  "name": "NotOperator",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NotOwner",
  "inputs": []
 },
 {
  "type": "error",
  "name": "OffMark",
  "inputs": []
 },
 {
  "type": "error",
  "name": "OverCap",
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
  "name": "TooSoon",
  "inputs": []
 },
 {
  "type": "error",
  "name": "TransferFailed",
  "inputs": []
 }
] as const;
