#!/usr/bin/env python3
"""Finds one live loop's three transactions and its latency.

Usage: proof.py <action chain: base|uni> <ruleId> <origin tx hash> [origin chain: base|uni]

origin tx (the swap, on the origin chain) -> the Watcher's request on Lasna (`Requested` for this rule)
-> the callback on the action chain (the Executor's `Ack` for that request). Latency is callback block time
minus origin block time: milliseconds on Base Sepolia (`timestampMs`), whole seconds on Unichain Sepolia.
Reads addresses from packages/shared/addresses/testnet.json. Standard library only; a few RPC calls per proof.
"""
import json
import os
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BOOK = json.load(open(os.path.join(ROOT, "packages/shared/addresses/testnet.json")))
RPC = {
    "base": "https://base-sepolia-rpc.publicnode.com",
    "uni": "https://sepolia.unichain.org",
    "lasna": "https://lasna-rpc.rnk.dev",
}
KEY = {"base": "baseSepolia", "uni": "unichainSepolia"}
EXPLORER = {
    "base": "https://base-sepolia.blockscout.com/tx/",
    "uni": "https://unichain-sepolia.blockscout.com/tx/",
    "lasna": "https://lasna.reactscan.net/tx/",
}


def rpc(chain, method, params):
    req = urllib.request.Request(
        RPC[chain],
        data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
        headers={"Content-Type": "application/json", "User-Agent": "tsuneni-proof"},
    )
    out = json.load(urllib.request.urlopen(req, timeout=30))
    if "error" in out:
        raise SystemExit(f"{chain} {method}: {out['error']}")
    return out["result"]


def keccak(sig):
    import subprocess

    return subprocess.check_output(["cast", "keccak", sig]).decode().strip()


def block_time(chain, number):
    b = rpc(chain, "eth_getBlockByNumber", [hex(number), False])
    ms = b.get("timestampMs")
    return (int(ms, 16), "ms") if ms else (int(b["timestamp"], 16) * 1000, "s")


def main():
    action, rule_id, origin_tx = sys.argv[1], int(sys.argv[2]), sys.argv[3]
    origin = sys.argv[4] if len(sys.argv) > 4 else action
    chain_id = BOOK[KEY[action]]["chainId"]
    executor = BOOK[KEY[action]]["executor"]
    watcher = BOOK["lasna"]["watcher"]

    rcpt = rpc(origin, "eth_getTransactionReceipt", [origin_tx])
    o_block = int(rcpt["blockNumber"], 16)
    o_time, o_unit = block_time(origin, o_block)

    # the Watcher's request for this rule that followed this origin (generation 4: Requested(chainId idx, ruleId idx,
    # requestId idx, tokenId, tick, crossedAt)): the first one at or after the origin's time, not merely the latest
    lasna_head = int(rpc("lasna", "eth_blockNumber", []), 16)
    head_s = int(rpc("lasna", "eth_getBlockByNumber", [hex(lasna_head), False])["timestamp"], 16)
    origin_s = o_time / 1000  # block_time returns milliseconds either way
    # Lasna makes about a block a second: start a little before the origin, at most 3,000 blocks after it
    start = max(0, lasna_head - int(head_s - origin_s) - 60)
    req_topic = keccak("Requested(uint256,uint256,uint64,uint256,int24,uint48)")
    logs = rpc("lasna", "eth_getLogs", [{
        "fromBlock": hex(start), "toBlock": hex(min(lasna_head, start + 3000)), "address": watcher,
        "topics": [req_topic, "0x%064x" % chain_id, "0x%064x" % rule_id],
    }])
    after = [l for l in logs if int(rpc("lasna", "eth_getBlockByNumber", [l["blockNumber"], False])["timestamp"], 16) >= origin_s - 2]
    if not after:
        raise SystemExit("no request on Lasna yet for this rule after this origin")
    req = after[0]
    request_id = int(req["topics"][3], 16)

    # the Executor's ack for that request (Ack(requestId idx, ruleId idx, status, reason, tokenId))
    ack_topic = keccak("Ack(uint64,uint256,uint8,uint8,uint256)")
    # same chain: from the origin block; cross-chain: the action chain's recent blocks (its RPC caps log ranges)
    from_block = o_block if origin == action else int(rpc(action, "eth_blockNumber", []), 16) - 900
    acks = rpc(action, "eth_getLogs", [{
        "fromBlock": hex(from_block), "toBlock": "latest", "address": executor,
        "topics": [ack_topic, "0x%064x" % request_id],
    }])
    if not acks:
        raise SystemExit(f"request {request_id} not delivered yet")
    ack = acks[0]
    data = ack["data"][2:]
    status, reason = int(data[0:64], 16), int(data[64:128], 16)
    c_block = int(ack["blockNumber"], 16)
    c_time, c_unit = block_time(action, c_block)
    unit = "ms" if (o_unit == "ms" and c_unit == "ms") else "s"
    latency = c_time - o_time

    print(json.dumps({
        "rule": rule_id, "requestId": request_id, "status": ["done", "skipped", "failed"][status], "reason": reason,
        "origin": {"chain": origin, "tx": origin_tx, "block": o_block, "timeMs": o_time, "url": EXPLORER[origin] + origin_tx},
        "reactive": {"tx": req["transactionHash"], "block": int(req["blockNumber"], 16), "url": EXPLORER["lasna"] + req["transactionHash"]},
        "callback": {"chain": action, "tx": ack["transactionHash"], "block": c_block, "timeMs": c_time, "url": EXPLORER[action] + ack["transactionHash"]},
        "latency": f"{latency} ms" if unit == "ms" else f"{latency / 1000:.0f} s",
    }, indent=2))


if __name__ == "__main__":
    main()
