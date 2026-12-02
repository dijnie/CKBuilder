# Week 3 scripts

These are plain Node.js ES modules that use `@ckb-ccc/core` and `@ckb-ccc/spore` from the root `node_modules` and the shared helpers in [`week-02/work/scripts/lib.js`](../../week-02/work/scripts/lib.js). Run them from the repository root with the `npm run week3:*` scripts.

| Script | npm script | What it does |
| --- | --- | --- |
| `scripts/issue-token.js` | `week3:mint` | Mints `--amount` units (default 1000000) of an xUDT token owned by the shared Pudge wallet. |
| `scripts/transfer-token.js` | `week3:transfer` | Sends `--amount` units (default 250000) to `--to` (default: the receiver wallet), with a token change output back to the owner. |
| `scripts/token-balance.js` | `week3:balance` | Prints the token balance and Cell count for the owner and receiver wallets. |
| `../../week-02/work/scripts/inspect-tx.js` | `week3:inspect` | Prints a transaction's inputs, outputs, Type Scripts, `outputs_data`, cell deps, and fee, using raw JSON-RPC. |
| `scripts/create-dob.js` | `week3:dob-create` | Creates a DOB: a Spore Cell holding `--file` (default `assets/ckbuilder-dob.png`) with content type `--type` (default `image/png`). |
| `scripts/read-dob.js` | `week3:dob-read` | Finds a live Spore by id with CCC, decodes its SporeData, and saves image content to `week-03/evidence/`. |
| `scripts/token.js` | — | Shared xUDT Type Script, `u128` amount encoding, and balance lookup. |

`issue-token.js`, `transfer-token.js`, and `create-dob.js` also accept `--dry-run`, which builds and signs the transaction, estimates its cycles, and stops without sending it.
