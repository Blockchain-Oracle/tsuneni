// Generated from contracts/out (forge build). Regenerate after any contract change:
// python3 packages/shared/scripts/abis.py
export const testnetFunderAbi = [
 {
  "type": "constructor",
  "inputs": [
   {
    "name": "operator_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "weth_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "usdc_",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "executor_",
    "type": "address",
    "internalType": "address"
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
  "name": "executor",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "contract ITopUpFor"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "fund",
  "inputs": [
   {
    "name": "grants",
    "type": "tuple[]",
    "internalType": "struct TestnetFunder.Grant[]",
    "components": [
     {
      "name": "wallet",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "eth",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "weth",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "usdc",
      "type": "uint128",
      "internalType": "uint128"
     },
     {
      "name": "budget",
      "type": "uint128",
      "internalType": "uint128"
     }
    ]
   }
  ],
  "outputs": [],
  "stateMutability": "payable"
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
  "name": "reserve",
  "inputs": [],
  "outputs": [
   {
    "name": "eth",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "wethBal",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "usdcBal",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "setExecutor",
  "inputs": [
   {
    "name": "executor_",
    "type": "address",
    "internalType": "address"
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
    "name": "operator_",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "usdc",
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
  "name": "Funded",
  "inputs": [
   {
    "name": "wallet",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "eth",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "weth",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "usdc",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "budget",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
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
  "name": "SendFailed",
  "inputs": []
 }
] as const;
