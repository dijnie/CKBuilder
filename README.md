# CKBuilder

A learning log for the CKBuilder program.

- [Week 1 — OffCKB and the first CKB script deployment](week-01/README.md)
- [Week 1 — TypeScript project](week-01/work/README.md)
- [Week 2 — Transfer CKB, store data on a Cell, and inspect over RPC](week-02/README.md)
- [Week 3 — Mint and transfer an xUDT token, and create a Spore DOB](week-03/README.md)
- [Week 4 — Build a simple hash lock, with accepted and rejected unlocks](week-04/README.md)
- [Week 5 — Image proof of existence: certify and verify images with their hash in a Cell](week-05/README.md)

## Shared Pudge Testnet wallet

From the repository root, run `npm ci` and then `npm run wallet:testnet` to create the shared wallet or sync its public address. The command prints the address and faucet URL. The private key remains in `testnet-wallet/pudge.key`, which Git ignores.
