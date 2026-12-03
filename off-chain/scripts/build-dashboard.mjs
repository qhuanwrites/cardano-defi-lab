// Build web/index.html from web/template.html, embedding a snapshot of the live
// vesting positions so the page works without a backend (and without CORS).
//
//   node scripts/build-dashboard.mjs
//
// Re-run it whenever you want the committed page to show fresh chain state.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, "..", "..", "web");
const SCRIPT_ADDRESS = "addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq";
const KOIOS = "https://preview.koios.rest/api/v1";

const res = await fetch(`${KOIOS}/address_utxos`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ _addresses: [SCRIPT_ADDRESS], _extended: true }),
});
if (!res.ok) throw new Error(`Koios ${res.status} ${res.statusText}`);
const utxos = await res.json();

const snapshot = { generatedAt: new Date().toISOString(), address: SCRIPT_ADDRESS, utxos };
const template = readFileSync(join(WEB, "template.html"), "utf8");
const html = template.replace("__SNAPSHOT__", JSON.stringify(snapshot));
if (html === template) throw new Error("placeholder __SNAPSHOT__ not found in template.html");
writeFileSync(join(WEB, "index.html"), html);

console.log(`wrote web/index.html with ${utxos.length} utxo(s) as of ${snapshot.generatedAt}`);
