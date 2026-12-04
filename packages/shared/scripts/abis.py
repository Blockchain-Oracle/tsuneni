# Writes packages/shared/src/abis/executor.ts from Foundry's build output (run `forge build` in contracts/ first).
# The Executor's external libraries (RuleBook, ActionBook, MoveBook) run by delegatecall, so their events are logged
# from the Executor's address: they're merged in, so a log from the Executor always decodes.
import json, pathlib
root = pathlib.Path(__file__).resolve().parents[3]
out = root / "contracts/out"
abi = json.loads((out / "Executor.sol/Executor.json").read_text())["abi"]
def sig(e): return e["name"] + "(" + ",".join(i["type"] for i in e["inputs"]) + ")"
seen = {sig(e) for e in abi if e["type"] == "event"}
for lib in ("RuleBook", "ActionBook", "MoveBook"):
    for e in json.loads((out / f"{lib}.sol/{lib}.json").read_text())["abi"]:
        if e["type"] == "event" and sig(e) not in seen:
            abi.append(e); seen.add(sig(e))
(root / "packages/shared/src/abis/executor.ts").write_text(
    "// Generated from contracts/out (forge build): the Executor's ABI plus its libraries' events. Regenerate after any\n"
    "// contract change: python3 packages/shared/scripts/abis.py\n"
    "export const executorAbi = " + json.dumps(abi, indent=1) + " as const;\n"
)
print(len([e for e in abi if e["type"] == "event"]), "events")

# The Watcher (Lasna), the Testnet PriceMover and TestnetFunder: whole ABIs, for the indexer and the app.
for name, src, const in (("watcher", "Watcher.sol/Watcher.json", "watcherAbi"), ("priceMover", "PriceMover.sol/PriceMover.json", "priceMoverAbi"), ("testnetFunder", "TestnetFunder.sol/TestnetFunder.json", "testnetFunderAbi")):
    a = json.loads((out / src).read_text())["abi"]
    (root / f"packages/shared/src/abis/{name}.ts").write_text(
        "// Generated from contracts/out (forge build). Regenerate after any contract change:\n"
        "// python3 packages/shared/scripts/abis.py\n"
        f"export const {const} = " + json.dumps(a, indent=1) + " as const;\n"
    )
    print(name, len([e for e in a if e["type"] == "event"]), "events")

# Generation 5's copy trading: the CopyExecutor (each action chain; CopyBook's events are logged from its address)
# and the Copier (Lasna).
ce = json.loads((out / "CopyExecutor.sol/CopyExecutor.json").read_text())["abi"]
seen = {sig(e) for e in ce if e["type"] == "event"}
for e in json.loads((out / "CopyBook.sol/CopyBook.json").read_text())["abi"]:
    if e["type"] == "event" and sig(e) not in seen:
        ce.append(e); seen.add(sig(e))
for name, a, const in (("copyExecutor", ce, "copyExecutorAbi"), ("copier", json.loads((out / "Copier.sol/Copier.json").read_text())["abi"], "copierAbi")):
    (root / f"packages/shared/src/abis/{name}.ts").write_text(
        "// Generated from contracts/out (forge build). Regenerate after any contract change:\n"
        "// python3 packages/shared/scripts/abis.py\n"
        f"export const {const} = " + json.dumps(a, indent=1) + " as const;\n"
    )
    print(name, len([e for e in a if e["type"] == "event"]), "events")
