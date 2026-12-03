# StreamVault 鈥?submission notes

**Cardano DevX Hackathon 路 solo entry 路 Qiangsheng Huan**

Repo: https://github.com/qhuanwrites/cardano-defi-lab
Live dashboard: https://qhuanwrites.github.io/cardano-defi-lab/web/index.html

## What it is

StreamVault is a working reference implementation of **token streaming for DAO grants**
on Cardano, built on the two pieces the hackathon asks for:

- **cardano-init** generated the project (`on-chain/` Pebble, `off-chain/` MeshJS,
  `devnet/` Yaci, `blueprint/`, `spec/`) and still drives the build through `just`.
- **Contracts Library** (`@contracts-library/meshjs`) supplies the audited Plutus V3
  linear-vesting validator and the MeshJS transaction builders. No hand-rolled validator
  is needed to get a real product: `buildLockTx`, `buildClaimTx` and `buildCancelTx`
  cover the whole lifecycle.

The point of the project is developer experience: a grant programme can be run from a
CLI in three commands, and anyone can audit the state from a static web page.

## What actually ran on chain (preview testnet)

| Step | Transaction |
| --- | --- |
| Lock 100 ADA under a linear schedule | [`2d721ad9鈥](https://preview.cardanoscan.io/transaction/2d721ad92706943a5858b9b9669e08a3a05cf20b9e199f439c3bc4570806b47f) |
| Claim after full vesting 鈥?script emptied | [`4a468494鈥](https://preview.cardanoscan.io/transaction/4a468494a870bd6e94c611d8813a345528cb509cd0f0f3504c8de466241e6400) |
| Second lock, 4-hour schedule, half pre-vested | [`3263f0c4鈥](https://preview.cardanoscan.io/transaction/3263f0c469af7a10de8c8a27efe5eb820cafad54ca23c3cd4730ebe162e89554) |
| **Partial** claim 鈥?50.8 ADA released, 49.19 ADA stays locked | [`2dc95542鈥](https://preview.cardanoscan.io/transaction/2dc955423d498bac8f17c713d7d943b41897a1d90f76de7084d9e5688f7e485a) |
| Lock 20 ADA with recoveryTime = +2 min | [`02ee3bb5…`](https://preview.cardanoscan.io/transaction/02ee3bb53ebe5232f75122070120650f248d7129960b27446d7654c1b9c50575) |
| **Cancel** — locker recovers the whole remainder after recoveryTime | [`eb41636b…`](https://preview.cardanoscan.io/transaction/eb41636b7ae16f4f96fd381a1152266152c66b82a948da07fd39e5ea677fae08) |

The partial claim is the interesting case: the validator requires the continuing output to
hold exactly `total 鈭?vested(now)` under the same datum, so the transaction has to leave
the remainder locked. The dashboard reads that remaining UTxO straight from chain state.

## Reproduce

```bash
# toolchain: node >= 22, just, a Cardano wallet with preview tADA
cd off-chain
node scripts/vesting-demo.mjs lock     # create a position
node scripts/vesting-demo.mjs status   # vested / still locked, from chain
node scripts/vesting-demo.mjs claim    # withdraw the vested portion
node scripts/build-dashboard.mjs       # regenerate web/index.html from chain state
```

`just build` / `just test` still run the cardano-init pipeline (Pebble on-chain tests +
MeshJS off-chain tests); CI runs both on every push.

## What we learned (and fixed)

1. `MeshWallet.brew(true)` in MeshJS 1.9 returns a **bech32 xprv string**, not a word
   list 鈥?wallets must be built with `key: { type: "root", bech32 }`.
2. The claim builder turns `now` into a slot and uses it as the validity-range lower
   bound. Preview nodes can lag a local clock by ~45 s, which surfaces as
   `OutsideValidityIntervalUTxO`; back-dating `now` by two minutes fixes it.
3. `KoiosProvider` does not implement `fetchCostModels`; MeshJS warns and falls back to
   built-in cost models, which is fine on preview.
4. Aiken binaries crash on this machine's CPU (no AVX-512), so the on-chain component
   uses **Pebble** 鈥?which cardano-init supports as a first-class option.

## Next

- Wire the DAO module of the Contracts Library so a treasury can approve a grant and
  stream it in one flow.
- Turn the cancel path into a one-command demo in the dashboard.
- Replace the snapshot dashboard with a small indexer so it updates without a rebuild.
