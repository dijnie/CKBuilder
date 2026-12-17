# Builder Track Weekly Report — Week 5

**Name:** dijnie

**Practice date:** December 17, 2026

## Courses and resources

- [Store Data on Cell](https://docs.nervos.org/docs/dapp/store-data-on-cell), reused from Week 2
- [CKB JSON-RPC: `get_cells`, `get_live_cell`, `get_transaction`, and `get_header`](https://github.com/nervosnetwork/ckb/blob/develop/rpc/README.md)
- [CCC SDK](https://github.com/ckb-devrel/ccc)

## Key learnings

- **What the app proves.** A Cell that holds the SHA-256 hash of an image is committed in a block, and every block header has a timestamp. If someone later shows an image whose hash matches the Cell, the image existed no later than that block. The chain does not need to store the image: 32 bytes of hash are enough, and changing a single pixel produces a completely different hash.
- **The proof is a plain Cell.** The Cell uses the wallet's secp256k1 lock and has no Type Script. Its data is the marker `ckbproof`, then the 32-byte hash, then a short UTF-8 label. The proof for `original.png` is 52 bytes of data, so the Cell needs 8 + 53 + 52 = **113 CKB**. The fee was only 516 shannons.
- **The indexer can search by data prefix.** `get_cells` accepts a filter on `output_data` with the search mode `prefix`. Verifying an image asks for Cells under the certifier's lock whose data starts with `ckbproof` followed by the image's hash. The app does not have to download and scan every Cell in the wallet.
- **Who certified matters.** Anyone can write any hash into their own Cell, so a proof only means something together with its certifier. Verification therefore searches under a given certifier's lock (this wallet by default), and every certificate shows the certifier's address.
- **The timestamp comes from the block header.** `get_transaction` gives the block hash, and `get_header` gives that block's `timestamp` in milliseconds.
- **A proof outlives its Cell.** If the proof Cell is spent, it is no longer live and the indexer search no longer finds it. The certificate can still be read by OutPoint from `get_transaction`, because the transaction stays in the chain's history.

## Practical progress

I built an **image proof-of-existence** application. In Week 4 I had planned a notes app, but notes are almost the same as the Store Data on Cell tutorial, so I changed it to an application with a real use. The source and setup instructions are in [`work/README.md`](work/README.md).

- [`work/scripts/proof.js`](work/scripts/proof.js) is the core. It hashes images, encodes and decodes the proof data, and implements certify, verify, read, and list. It reuses the client and wallet helpers from Week 2.
- [`work/app/`](work/app/) is a web app: a small Node HTTP server with a JSON API and a single HTML page. The page hashes the chosen image in the browser with `crypto.subtle`, so only the hash reaches the server. Certifying the same image twice returns the existing proof and sends nothing.
- [`work/scripts/proof-cli.js`](work/scripts/proof-cli.js) runs the same operations in the terminal and produces the logs in [`evidence/`](evidence/).
- Two sample images are in [`work/assets/`](work/assets/). `original.png` was certified. `edited.png` is the same image with one pixel changed to red, which shows that an edited image does not verify.
- Bad input is rejected before anything is sent: a file that is not a PNG, JPEG, GIF, or WebP image, a malformed hash, a label longer than 64 bytes, an unknown certifier address, and a malformed OutPoint.

Certify transactions on the Pudge Testnet:

| Step | Transaction | Block | Result |
| --- | --- | --- | --- |
| Certify `original.png` (CLI) | [`0x71fa517b…53635fbd`](https://testnet.explorer.nervos.org/transaction/0x71fa517bf3010bd85e4393ed112f9226c04de25989ca0af64d671f5053635fbd) | 23,417,304 (2026-12-17 13:42:36 UTC) | 113 CKB proof Cell with 52 bytes of data. Fee 516 shannons. |
| Certify a JPEG photo (web app) | [`0x7e234a85…634285e6`](https://testnet.explorer.nervos.org/transaction/0x7e234a850c983221cf258c23c459e1710ac444d4b1ad80b8f6ad84b6634285e6) | 23,417,387 (2026-12-17 13:53:59 UTC) | 154 CKB proof Cell with 93 bytes of data, including a 53-byte file-name label. Fee 601 shannons. |

## Environment

- Node.js v26, `@ckb-ccc/core` 1.14, the public Pudge RPC at `https://testnet.ckb.dev`, and the shared wallet in `testnet-wallet/pudge.key`. No build step is needed.

From the repository root:

```bash
npm ci
npm run week5:app             # web app at http://127.0.0.1:5175
npm run week5:wallet          # address and balance
npm run week5:certify         # certify work/assets/original.png
npm run week5:verify          # verify original.png: VERIFIED
npm run week5:verify-edited   # verify edited.png (one pixel changed): NOT CERTIFIED
npm run week5:show            # read the certificate by its OutPoint
npm run week5:list            # list the wallet's proofs
npm run week5:inspect         # inspect the certify transaction over RPC
```

## Evidence

### Demo: the web app

The web app connected to the shared Pudge wallet:

![Wallet panel showing the Pudge Testnet address and balance](screenshot/app-wallet.png)

**Certify.** I chose a JPEG photo (183,335 bytes). The page hashed it in the browser and sent only the hash. The server built and signed the transaction, which was committed in block 23,417,387. The proof Cell holds 154 CKB because the 53-byte file name is stored as the label.

![Certify panel showing the photo, its SHA-256, and the committed transaction](screenshot/app-certify.png)

**Verify.** Choosing the same photo again finds the proof under the wallet's lock.

![Verify panel showing that the exact image existed by block 23417387](screenshot/app-verify.png)

**Look up a certificate** by its OutPoint:

![Certificate lookup by OutPoint](screenshot/app-lookup.png)

The same transaction on the CKB Explorer has 2 inputs, which were the CKB returned by the two deleted test notes. Output `#0` is the 154 CKB proof Cell, and output `#1` is the change. The fee was 601 shannons and the cost was 1,623,495 cycles.

![CKB Explorer showing the certify transaction from the web app](screenshot/explorer-certify.png)

The server log ([`evidence/app-server.log`](evidence/app-server.log)) comes from a test run of the API on port 5176. It shows a verified image, a not-certified edited image, the same image checked against a different certifier, a repeated certify that sent nothing, and two rejected inputs:

```text
GET /api/verify 0xee69c5d4f1fedd32d81371eae23d2d83477f65bef11898062d76d26348d98eda -> VERIFIED
GET /api/verify 0x9aff54d308a9fcd63fa820175db24fd7a9f753fe5a89c7cce6ec056ee4920dfa -> NOT CERTIFIED
GET /api/verify 0xee69c5d4f1fedd32d81371eae23d2d83477f65bef11898062d76d26348d98eda -> NOT CERTIFIED
POST /api/certify 0xee69c5d4f1fedd32d81371eae23d2d83477f65bef11898062d76d26348d98eda -> already certified in 0x71fa517bf3010bd85e4393ed112f9226c04de25989ca0af64d671f5053635fbd:0 (1276 ms)
POST /api/certify: The image hash must be 32 bytes of hex (a SHA-256 digest).
GET /api/verify: Unknown address format nope
```

The third line checks `original.png` against the Week 2 receiver wallet as the certifier, which never certified it.

### Certify an image

[Raw log](evidence/certify.log)

```text
Image:   original.png (image/png, 4859 bytes)
SHA-256: 0xee69c5d4f1fedd32d81371eae23d2d83477f65bef11898062d76d26348d98eda

Certify tx sent: 0x71fa517bf3010bd85e4393ed112f9226c04de25989ca0af64d671f5053635fbd
Proof Cell: 113 CKB = 8 (capacity) + 53 (secp256k1 lock) + 52 (data) bytes
Fee: 516 shannons
Proof 0x71fa517bf3010bd85e4393ed112f9226c04de25989ca0af64d671f5053635fbd:0  [live]
  image SHA-256: 0xee69c5d4f1fedd32d81371eae23d2d83477f65bef11898062d76d26348d98eda
  label:         "original.png"
  block:         23417304  at 2026-12-17T13:42:36.663Z
  certifier:     ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2hu2w9xzd308jeqle7y2cyaax3pxwqcmqmzgn78
  capacity:      113 CKB
  data (hex):    0x636b6270726f6f66ee69c5d4f1fedd32d81371eae23d2d83477f65bef11898062d76d26348d98eda6f726967696e616c2e706e67
  explorer:      https://testnet.explorer.nervos.org/transaction/0x71fa517bf3010bd85e4393ed112f9226c04de25989ca0af64d671f5053635fbd
```

The data splits into `636b6270726f6f66` (`ckbproof`), `ee69c5d4…48d98eda` (the hash), and `6f726967696e616c2e706e67` (`original.png`).

### Verify the original image

[Raw log](evidence/verify-original.log)

```text
Image:   original.png (image/png, 4859 bytes)
SHA-256: 0xee69c5d4f1fedd32d81371eae23d2d83477f65bef11898062d76d26348d98eda

VERIFIED: this exact image existed no later than 2026-12-17T13:42:36.663Z (block 23417304).
```

### Verify the edited image

One red pixel changes the hash completely, so there is no proof for it. [Raw log](evidence/verify-edited.log)

```text
Image:   edited.png (image/png, 4868 bytes)
SHA-256: 0x9aff54d308a9fcd63fa820175db24fd7a9f753fe5a89c7cce6ec056ee4920dfa

NOT CERTIFIED: no proof of this exact image under the certifier's lock.
```

### Inspect the certify transaction

The only input is a plain balance Cell of the wallet. Output `0` is the proof and output `1` is the change. [Raw log](evidence/inspect-certify.log) · [Certificate](evidence/show.log) · [List](evidence/list.log)

```text
inputs (1):
  0: previous_output 0x31cfa876cc…3a330c58#1, since 0x0
     spends 79024.99963243 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}

outputs (2):
  0: 113 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}, type null
     outputs_data[0]: 0x636b6270726f6f66ee69c5d4f1fedd32d81371eae23d2d83477f65bef11898062d76d26348d98eda6f726967696e616c2e706e67 (binary) — 52 bytes
  1: 78911.99962727 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}, type null
     outputs_data[1]: 0x (empty) — 0 bytes

fee = inputs 79024.99963243 CKB - outputs 79024.99962727 CKB = 0.00000516 CKB
```

## Challenges

- **Choosing the idea.** I first built the notes app planned in Week 4 and tested it on Pudge. It was too close to the Store Data on Cell tutorial, so I changed it to image proof of existence, which reuses the same Cell-storage code for a real purpose. I deleted the two test notes, which returned their CKB to the wallet.
- **Wrong matches.** The wallet already owns other data Cells: the Week 2 message and, under the same lock, the 27,871 CKB `hash-lock.bc` code Cell from Week 4. Treating every data Cell as a proof would be wrong, so proofs start with the `ckbproof` marker, and the indexer query filters on it.
- **Keeping the image private.** Uploading the image to the server just to hash it would be unnecessary. The browser computes the SHA-256 with `crypto.subtle`, so the image never leaves the user's machine. The CLI computes the same hash with Node's `crypto`, and the result matches `sha256sum`.
- **Signing.** A browser cannot hold the shared wallet key safely, so the web page talks to a local Node server that signs for it. A version for other users would use a wallet connector such as CCC's, so that each user certifies with their own wallet and appears as the certifier.

## Next week

Study **Validation Model**, **Script Basics**, and **Debugging**. Send a transaction that invokes a deployed script, inspect the node logs or the debugger, and record a failure case.
