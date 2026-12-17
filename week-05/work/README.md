# Week 5 — Image proof of existence

A small application for the Pudge Testnet that proves an image existed at a point in time. It writes the image's SHA-256 hash into a Cell. The block that commits the Cell has a timestamp, so anyone holding the same image can later show that it existed no later than that block. Changing even one pixel changes the hash, so an edited image does not verify.

The image itself never goes on chain, and in the web app it never leaves the browser: the page hashes the file with `crypto.subtle` and sends only the 32-byte hash.

It is plain Node.js with no build step. It uses `@ckb-ccc/core` from the root `node_modules` and the shared wallet helpers in [`week-02/work/scripts/lib.js`](../../week-02/work/scripts/lib.js), so it signs with the shared wallet in `testnet-wallet/pudge.key`.

## Setup

From the repository root:

```bash
npm ci                    # installs @ckb-ccc/core
npm run wallet:testnet    # creates testnet-wallet/pudge.key if needed and prints the faucet URL
npm run week5:wallet      # shows the address and balance; fund it from the faucet if the balance is 0
```

## Web app

```bash
npm run week5:app         # then open http://127.0.0.1:5175
```

The page has four parts:

1. **Certify an image.** Choose an image to see its preview and SHA-256, optionally edit the label, then click **Certify on chain**. Sending waits until the transaction is committed, which takes about 10–30 seconds. If this wallet already certified the same image, the existing proof is shown and nothing is sent.
2. **Verify an image.** Choose an image, and the page checks the chain for a proof of that exact hash. By default the certifier is this wallet; enter another address to check someone else's proofs.
3. **Look up a certificate** by its OutPoint, `0x<txHash>:<index>`.
4. **Certified images**: the wallet's live proofs.

The server holds the wallet key and signs for the page, so it only listens on `127.0.0.1`. Set `PORT` to use a different port.

| Endpoint | What it does |
| --- | --- |
| `GET /api/wallet` | Address, lock args, and balance. |
| `POST /api/certify` with `{"hash": "0x…", "label": "…"}` | Writes a proof, or returns the existing proof of that hash. |
| `GET /api/verify?hash=0x…[&certifier=ckt1…]` | Proofs of that hash under the certifier's lock, oldest first. An empty list means not certified. |
| `GET /api/proof?outPoint=0x…:0` | Reads one certificate. A spent Cell is read from its transaction and marked `spent`. |
| `GET /api/proofs` | The wallet's live proofs, newest first. |

## CLI

```bash
node week-05/work/scripts/proof-cli.js wallet
node week-05/work/scripts/proof-cli.js certify <image> [label]
node week-05/work/scripts/proof-cli.js verify <image> [certifierAddress]
node week-05/work/scripts/proof-cli.js show 0x<txHash>:0
node week-05/work/scripts/proof-cli.js list
```

The CLI accepts PNG, JPEG, GIF, and WebP files, detected from their first bytes. `verify` exits with code `2` when the image is not certified. You can check a hash independently with `sha256sum <image>`.

The `npm run week5:*` scripts in the root `package.json` run these commands on the two sample images in [`assets/`](assets/) and save their output to `week-05/evidence/`. `edited.png` is `original.png` with one pixel changed to red.

## Files

| File | Role |
| --- | --- |
| [`scripts/proof.js`](scripts/proof.js) | Core: hashing, the proof data format, and the certify, verify, read, and list operations. |
| [`scripts/proof-cli.js`](scripts/proof-cli.js) | Terminal interface. |
| [`app/server.js`](app/server.js) | Local HTTP server with a JSON API over the core. |
| [`app/index.html`](app/index.html) | The single-page UI, which hashes images in the browser. |

## Proof format

- Lock: the certifier's secp256k1 lock. Type: none.
- Data, 40 to 104 bytes:

  | Bytes | Content |
  | --- | --- |
  | 0–7 | `ckbproof` in ASCII, a marker that tells proofs apart from the wallet's other data Cells |
  | 8–39 | SHA-256 of the image file |
  | 40– | Label in UTF-8, usually the file name, at most 64 bytes |

- Capacity: CCC sets it to the minimum the Cell occupies, 8 + 53 + the data length in CKB. A proof labelled `original.png` needs 113 CKB.
- Lookup: `verify` asks the indexer for Cells under the certifier's lock whose data starts with `ckbproof` followed by the hash (`get_cells` with an `output_data` prefix filter), so it does not scan the whole wallet.
