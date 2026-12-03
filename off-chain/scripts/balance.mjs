// Check the preview-testnet balance of the demo wallet.
// Reads the root key from Windows Credential Manager (never from a file).
import { MeshWallet, KoiosProvider } from "@meshsdk/core";
import { execFileSync } from "node:child_process";

const ADDR = "addr_test1qzlmpg2z4hmdauhjy3scr75h8afnkq7f3tf0692dlftq3ap2cuzgwa3054rjur28ds7v4vzd7dptq2mpgy0jyx9pgt4qf8mlgz";

function readCred(target) {
  const ps = `$sig = @'
using System; using System.Runtime.InteropServices;
public class CredR {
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
[CredR]::Get('${target}')`;
  return execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" }).trim();
}

const rootKey = readCred("CardanoPreviewRootKey");
if (!rootKey) throw new Error("CardanoPreviewRootKey not found in Credential Manager");

const wallet = new MeshWallet({ networkId: 0, key: { type: "root", bech32: rootKey } });
const addr = await wallet.getChangeAddress();
console.log("wallet address:", addr, addr === ADDR ? "(matches expected)" : "(MISMATCH!)");

const provider = new KoiosProvider("preview");
const utxos = await provider.fetchAddressUTxOs(addr);
let total = 0n;
for (const u of utxos) {
  for (const a of u.output.amount) if (a.unit === "lovelace") total += BigInt(a.quantity);
}
console.log("utxos:", utxos.length, "balance ADA:", Number(total) / 1e6);
