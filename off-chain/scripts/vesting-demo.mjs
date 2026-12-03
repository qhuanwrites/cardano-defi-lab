// End-to-end vesting demo on Cardano preview testnet, using
// @contracts-library/meshjs (the hackathon-required ContractsLibrary) on top of
// the cardano-init scaffold.
//
//   node scripts/vesting-demo.mjs lock     -> locks ADA into the vesting script
//   node scripts/vesting-demo.mjs status   -> shows the script UTxO and vested amount
//   node scripts/vesting-demo.mjs claim    -> beneficiary claims the vested portion
//
// The wallet root key lives in Windows Credential Manager (CardanoPreviewRootKey).

import { MeshWallet, KoiosProvider, MeshTxBuilder, resolvePaymentKeyHash } from "@meshsdk/core";
import {
  buildLockTx,
  buildClaimTx,
  vestingScriptAddress,
  vestedQuantity,
  requiredRemainder,
} from "@contracts-library/meshjs";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const STATE = join(HERE, "..", "data", "vesting.json");
const NETWORK = "preview";
const NETWORK_ID = 0;
const LOCK_ADA = 100n; // ADA locked into the schedule

function readCred(target) {
  const ps = `$sig = @'
using System; using System.Runtime.InteropServices;
public class CredR2 {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct CREDENTIAL { public int Flags; public int Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten; public int CredentialBlobSize;
    public IntPtr CredentialBlob; public int Persist; public int AttributeCount; public IntPtr Attributes;
    public string TargetAlias; public string UserName; }
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern bool CredReadW(string target, int type, int flags, out IntPtr cred);
  public static string Get(string target) {
    IntPtr p; if (!CredReadW(target, 1, 0, out p)) return null;
    var c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
    return Marshal.PtrToStringUni(c.CredentialBlob, c.CredentialBlobSize / 2);
  }
}
'@
Add-Type -TypeDefinition $sig
[CredR2]::Get('${target}')`;
  return execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" }).trim();
}

const provider = new KoiosProvider(NETWORK);
const wallet = new MeshWallet({
  networkId: NETWORK_ID,
  key: { type: "root", bech32: readCred("CardanoPreviewRootKey") },
  fetcher: provider,
  submitter: provider,
});

const address = await wallet.getChangeAddress();
const pkh = resolvePaymentKeyHash(address);
const scriptAddress = vestingScriptAddress(NETWORK_ID);

function saveState(obj) {
  mkdirSync(dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify(obj, null, 2));
}
function loadState() {
  if (!existsSync(STATE)) throw new Error("no data/vesting.json 鈥?run `lock` first");
  return JSON.parse(readFileSync(STATE, "utf8"));
}

async function lock() {
  const now = Date.now();
  const datum = {
    beneficiary: { kind: "key", hash: pkh },
    locker: { kind: "key", hash: pkh },
    vesting: [{ policyId: "", assetName: "", total: LOCK_ADA * 1_000_000n }],
    // half already vested at lock time, fully vested two hours later
    startTime: now - 120 * 60 * 1000,
    endTime: now + 120 * 60 * 1000,
    recoveryTime: now + 24 * 60 * 60 * 1000,
  };

  const utxos = await wallet.getUtxos();
  const txBuilder = new MeshTxBuilder({ fetcher: provider, submitter: provider, network: NETWORK });
  const unsigned = await buildLockTx({
    txBuilder,
    datum,
    utxos,
    changeAddress: address,
    networkId: NETWORK_ID,
  });
  const signed = await wallet.signTx(unsigned, true);
  const txId = await provider.submitTx(signed);
  console.log("lock tx submitted:", txId);
  saveState({
    txId,
    datum: { ...datum, vesting: datum.vesting.map((v) => ({ ...v, total: v.total.toString() })) },
    lockedAt: new Date().toISOString(),
  });
  console.log("waiting for confirmation...");
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 6000));
    const found = (await provider.fetchAddressUTxOs(scriptAddress)).find(
      (u) => u.input.txHash === txId,
    );
    if (found) {
      console.log("confirmed at", scriptAddress);
      console.log("script utxo:", found.input.txHash + "#" + found.input.outputIndex);
      return;
    }
  }
  console.log("not confirmed within 3 minutes; check `status` later");
}

async function status() {
  const st = loadState();
  const utxos = await provider.fetchAddressUTxOs(scriptAddress);
  const mine = utxos.filter((u) => u.input.txHash === st.txId);
  console.log("script address:", scriptAddress);
  console.log("script utxos total:", utxos.length, "| ours:", mine.length);
  for (const u of mine) {
    const lovelace = u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0";
    console.log(`  ${u.input.txHash}#${u.input.outputIndex}  ${Number(lovelace) / 1e6} ADA`);
  }
  const d = st.datum;
  const total = BigInt(d.vesting[0].total);
  const now = Date.now();
  const vested = vestedQuantity(total, d.startTime, d.endTime, now);
  console.log("schedule:", new Date(d.startTime).toISOString(), "->", new Date(d.endTime).toISOString());
  console.log("vested now:", Number(vested) / 1e6, "ADA of", Number(total) / 1e6);
  const rem = requiredRemainder(
    { ...d, vesting: d.vesting.map((v) => ({ ...v, total: BigInt(v.total) })) },
    now,
  );
  console.log("must remain locked:", rem.map((r) => Number(r.total) / 1e6).join(", ") || "0 (fully vested)");
}

async function claim() {
  const st = loadState();
  const utxos = await provider.fetchAddressUTxOs(scriptAddress);
  const vestingUtxo = utxos.find((u) => u.input.txHash === st.txId);
  if (!vestingUtxo) throw new Error("vesting utxo not found on chain");

  const d = st.datum;
  const ZERO = 1666656000000; // preview system start, verified against Koios tip
  // back-date the lower bound by 2 minutes: preview nodes lag our clock by ~45s,
  // and the tx must be inside its validity interval when submitted.
  const slot = Math.floor((Date.now() - 120000 - ZERO) / 1000);
  const slotStartMs = ZERO + slot * 1000;
  console.log("claiming as of slot", slot, new Date(slotStartMs).toISOString());
  const datum = { ...d, vesting: d.vesting.map((v) => ({ ...v, total: BigInt(v.total) })) };

  const walletUtxos = await wallet.getUtxos();
  const collateralUtxo = walletUtxos.find(
    (u) => u.output.amount.length === 1 && Number(u.output.amount[0].quantity) >= 5_000_000,
  );
  if (!collateralUtxo) throw new Error("no pure-ada collateral utxo >= 5 ADA");

  const txBuilder = new MeshTxBuilder({ fetcher: provider, submitter: provider, network: NETWORK });
  const unsigned = await buildClaimTx({
    txBuilder,
    vestingUtxo,
    datum,
    now: slotStartMs,
    customSlotConfig: { zeroTime: 1666656000000, zeroSlot: 0, slotLength: 1000, startEpoch: 0, epochLength: 432000 },
    beneficiaryAddress: address,
    collateralUtxo,
    utxos: walletUtxos,
    network: NETWORK,
  });
  const signed = await wallet.signTx(unsigned, true);
  const txId = await provider.submitTx(signed);
  console.log("claim tx submitted:", txId);
  console.log("https://preview.cardanoscan.io/transaction/" + txId);
}

const cmd = process.argv[2] || "status";
if (cmd === "lock") await lock();
else if (cmd === "claim") await claim();
else await status();
