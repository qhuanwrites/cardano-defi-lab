// Cancel demo: lock a position with a short schedule, then have the locker
// recover the remainder after recoveryTime (the third action of the vesting
// contract, alongside lock and claim).
//
//   node scripts/vesting-cancel-demo.mjs lock    -> lock with end=+60s, recovery=+120s
//   node scripts/vesting-cancel-demo.mjs cancel  -> recover everything after recoveryTime
//
// Root key: Windows Credential Manager, target `CardanoPreviewRootKey`.

import { MeshWallet, KoiosProvider, MeshTxBuilder, resolvePaymentKeyHash } from "@meshsdk/core";
import { buildLockTx, buildCancelTx, vestingScriptAddress } from "@contracts-library/meshjs";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const STATE = join(HERE, "..", "data", "cancel-demo.json");
const NETWORK = "preview";
const NETWORK_ID = 0;
const ZERO = 1666656000000; // preview system start

function readCred(target) {
  const ps = `$sig = @'
using System; using System.Runtime.InteropServices;
public class CredR3 {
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
[CredR3]::Get('${target}')`;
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

const slotNow = () => Math.floor((Date.now() - ZERO) / 1000);
const slotStartMs = (slot) => ZERO + slot * 1000;

async function lock() {
  const now = Date.now();
  const datum = {
    beneficiary: { kind: "key", hash: pkh },
    locker: { kind: "key", hash: pkh },
    vesting: [{ policyId: "", assetName: "", total: 20n * 1_000_000n }],
    startTime: now,
    endTime: now + 60_000,
    recoveryTime: now + 120_000,
  };
  const utxos = await wallet.getUtxos();
  const txBuilder = new MeshTxBuilder({ fetcher: provider, submitter: provider, network: NETWORK });
  const unsigned = await buildLockTx({ txBuilder, datum, utxos, changeAddress: address, networkId: NETWORK_ID });
  const txId = await provider.submitTx(await wallet.signTx(unsigned, true));
  console.log("lock tx:", txId);
  mkdirSync(dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify({
    txId,
    datum: { ...datum, vesting: datum.vesting.map((v) => ({ ...v, total: v.total.toString() })) },
  }, null, 2));
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 6000));
    const found = (await provider.fetchAddressUTxOs(scriptAddress)).find((u) => u.input.txHash === txId);
    if (found) { console.log("confirmed; recoveryTime =", new Date(datum.recoveryTime).toISOString()); return; }
  }
  console.log("not confirmed yet");
}

async function cancel() {
  if (!existsSync(STATE)) throw new Error("run `lock` first");
  const st = JSON.parse(readFileSync(STATE, "utf8"));
  const d = st.datum;
  const datum = { ...d, vesting: d.vesting.map((v) => ({ ...v, total: BigInt(v.total) })) };
  const utxos = await provider.fetchAddressUTxOs(scriptAddress);
  const vestingUtxo = utxos.find((u) => u.input.txHash === st.txId);
  if (!vestingUtxo) throw new Error("vesting utxo not found (already spent?)");

  const walletUtxos = await wallet.getUtxos();
  const collateralUtxo = walletUtxos.find(
    (u) => u.output.amount.length === 1 && Number(u.output.amount[0].quantity) >= 5_000_000,
  );
  if (!collateralUtxo) throw new Error("no pure-ada collateral utxo >= 5 ADA");

  // back-date by 2 minutes: preview nodes lag the local clock
  const slot = slotNow() - 120;
  const now = slotStartMs(slot);
  console.log("cancelling as of", new Date(now).toISOString(), "(recoveryTime", new Date(d.recoveryTime).toISOString() + ")");
  if (now < d.recoveryTime) throw new Error("too early: recoveryTime not reached yet");

  const txBuilder = new MeshTxBuilder({ fetcher: provider, submitter: provider, network: NETWORK });
  const unsigned = await buildCancelTx({
    txBuilder,
    vestingUtxo,
    datum,
    now,
    lockerAddress: address,
    collateralUtxo,
    utxos: walletUtxos,
    network: NETWORK,
    customSlotConfig: { zeroTime: ZERO, zeroSlot: 0, slotLength: 1000, startEpoch: 0, epochLength: 432000 },
  });
  const txId = await provider.submitTx(await wallet.signTx(unsigned, true));
  console.log("cancel tx:", txId);
  console.log("https://preview.cardanoscan.io/transaction/" + txId);
}

const cmd = process.argv[2] || "lock";
if (cmd === "cancel") await cancel();
else await lock();
