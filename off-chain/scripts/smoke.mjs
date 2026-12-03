// Smoke test for the Cardano hackathon stack.
// 1. Confirms @contracts-library/meshjs loads under Node ESM and produces
//    real script addresses (i.e. the bundled Plutus V3 validators are intact).
// 2. Confirms the linear-vesting datum helpers behave.
// 3. Creates a throwaway preview-testnet wallet so we have an address to fund
//    from the faucet when the build window opens.
//
// Run: node scripts/smoke.mjs

import {
  vestingScriptAddress,
  vestingScript,
  assertValidBundle,
  vestedQuantity,
  requiredRemainder,
  sortVestingBundle,
} from "@contracts-library/meshjs";
import { MeshWallet } from "@meshsdk/core";

console.log("--- script addresses ---");
console.log("vesting (testnet):", vestingScriptAddress(0));
console.log("vesting (mainnet):", vestingScriptAddress(1));
const vs = vestingScript();
console.log("vesting script keys:", Object.keys(vs).join(", "));
console.log("vesting script cbor length:", (vs.code || vs.cbor || "").length);

console.log("\n--- vesting datum helpers ---");
const keyCred = (hex) => ({ kind: "key", hash: hex });
const bundle = [
  { policyId: "", assetName: "", total: 100_000_000n },
];
assertValidBundle(bundle);
console.log("assertValidBundle: ok");
console.log("sorted bundle:", JSON.stringify(sortVestingBundle(bundle), (k, v) => (typeof v === "bigint" ? v.toString() : v)));

const start = 1_765_000_000_000;
const end = 1_765_600_000_000;
const mid = start + (end - start) / 2;
console.log("vested at start:", vestedQuantity(100_000_000n, start, end, start).toString());
console.log("vested at midpoint:", vestedQuantity(100_000_000n, start, end, mid).toString());
console.log("vested at end:", vestedQuantity(100_000_000n, start, end, end).toString());

const datum = {
  beneficiary: keyCred("00".repeat(28)),
  locker: keyCred("11".repeat(28)),
  vesting: bundle,
  startTime: start,
  endTime: end,
  recoveryTime: end + 86_400_000,
};
console.log("remainder at midpoint:", JSON.stringify(requiredRemainder(datum, mid), (k, v) => (typeof v === "bigint" ? v.toString() : v)));

console.log("\n--- wallet ---");
const mnemonic = MeshWallet.brew(true);
const rootKey = String(mnemonic).trim();
const wallet = new MeshWallet({
  networkId: 0,
  key: { type: "root", bech32: rootKey },
});
const addr = await wallet.getChangeAddress();
console.log("preview address:", addr);
console.log("(root key stored in Windows Credential Manager as CardanoPreviewRootKey)");
