# Builder Track Weekly Report — Week 4

**Name:** dijnie

**Practice date:** December 8–9, 2026

## Courses and resources

- [Build a Simple Lock](https://docs.nervos.org/docs/dapp/simple-lock)
- [Example source: `examples/dApp/simple-lock`](https://github.com/nervosnetwork/docs.nervos.org/tree/master/examples/dApp/simple-lock)
- [`ckb-js-vm`](https://github.com/nervosnetwork/ckb-js-vm) and [`@ckb-js-std`](https://www.npmjs.com/package/@ckb-js-std/core)
- [CKB script error codes](https://nervosnetwork.github.io/ckb-script-error-codes/)
- [CCC SDK](https://github.com/ckb-devrel/ccc)

## Key learnings

### How the hash lock works

- A Lock Script decides who may spend a Cell. The secp256k1 lock from earlier weeks checks a signature. The hash lock checks a secret instead: the spender must reveal a **preimage** whose `blake2b` hash equals the hash stored in the lock's `args`.
- The contract ([`work/contracts/hash-lock/src/index.ts`](work/contracts/hash-lock/src/index.ts)) is about 15 lines of TypeScript. It reads the expected hash from `args[35..]`, loads `WitnessArgs.lock` of the first witness in its script group (`SOURCE_GROUP_INPUT`, index 0) as the preimage, hashes it with `hashCkb`, and returns `0` on a match or `11` on a mismatch.
- The contract is compiled to QuickJS bytecode (`dist/hash-lock.bc`) and is not executed directly by CKB-VM. The Lock Script's `code_hash` points to the **ckb-js-vm** interpreter (on Pudge `0x3e9b6bea…2918bed7`, `hash_type type`; on the devnet `0xac4db0d0…964dcb46`). The interpreter reads the first 35 bytes of `args` to find which bytecode Cell to load, then runs that bytecode with the rest of `args` available to it.
- Layout of the 67-byte `args` for the preimage `ckbuilder-week4`:

  | Bytes | Value | Meaning |
  | --- | --- | --- |
  | 0–1 | `0000` | ckb-js-vm flags |
  | 2–33 | `cd262cb3…1dd23519` | Code hash of `hash-lock.bc` (its data hash) |
  | 34 | `04` | Hash type of the bytecode reference: `data2` |
  | 35–66 | `2851fe86…2bce443f` | `blake2b("ckbuilder-week4")`, the expected hash |

- An unlock transaction needs **two `cell_deps`**: the ckb-js-vm interpreter Cell and the `hash-lock.bc` code Cell. It needs no signature. Witness `0` is a `WitnessArgs` whose `lock` field holds the raw UTF-8 bytes of the preimage.
- The preimage becomes public as soon as an unlock transaction is broadcast. Anyone who reads it can then spend the remaining Cells that use the same lock, including the change Cell, which goes back to the same hash lock. The lock is useful for learning how scripts work. It is not safe for real funds.

### Accepted and rejected cases

- **Accepted:** the witness preimage hashes to the value in `args`. The script returns `0`, the node accepts the transaction, and the recipient receives the CKB.
- **Rejected:** with a wrong preimage, the node refuses the transaction when it is submitted, with `TransactionScriptError { source: Inputs[0].Lock, cause: ValidationFailure: see error code 11 }`. Verification is atomic, so nothing changes on chain and the hash-lock Cell remains live.
- The same two cases also run offline in [`work/tests/hash-lock.mock.test.ts`](work/tests/hash-lock.mock.test.ts), where `ckb-testtool` verifies a mock transaction with `verifySuccess` and `verifyFailure(11)`.

## Practical progress

- Copied the official `simple-lock` example into [`work/`](work/), installed it with pnpm, and built `hash-lock.bc`.
- Ran the mock tests for the accepted and rejected cases.
- Tried the full flow on the OffCKB devnet first, then deployed `hash-lock.bc` to the Pudge Testnet with the shared wallet and ran the accepted and rejected cases there.
- **Deploy.** The [deploy transaction](https://testnet.explorer.nervos.org/transaction/0x39fdf78c812e5a1f395e336eb7b452c4296dd8ad3227797b5578a2f7f649a7f7) was committed in block **23,323,848**. It spent output `#1` of the Week 3 DOB transaction (107,439.99993079 CKB) and created the `hash-lock.bc` code Cell of **27,871 CKB** (27,810 bytes of bytecode plus the Cell's own fields) and 79,568.99964805 CKB of change. The fee was 28,274 shannons.
- **Fund.** The [funding transaction](https://testnet.explorer.nervos.org/transaction/0xb2f7336f4624e517ca0cb7ffa1a489ed513084045bdf7582ce6f50ef029cc8dc) was committed in block **23,323,854**. It locked 300 CKB with the hash of `ckbuilder-week4`. The fee was 512 shannons.
- **Rejected unlock.** With the witness preimage `wrong-preimage`, the Pudge node refused the transaction with `ValidationFailure … error code 11` from `Inputs[0].Lock`. The transaction never reached a block, and the 300 CKB Cell stayed live.
- **Accepted unlock.** With the correct preimage, the [unlock transaction](https://testnet.explorer.nervos.org/transaction/0xd34aff28ca07458b98c67899de736730e753117a986b34b7a8c5fbd768260bb3) was committed in block **23,323,896**. It spent the 300 CKB hash-lock Cell, sent 100 CKB to the Week 2 receiver wallet, and returned 199.99999501 CKB of change to the same hash lock. The fee was 499 shannons. `offckb debug` replayed the Lock Script from chain data: `Run result: 0`, **13,085,228 cycles**. The cycles are high compared with secp256k1 because the lock runs inside a JavaScript interpreter.
- Wrote [`work/scripts/hash-lock-cli.js`](work/scripts/hash-lock-cli.js) so that the whole flow runs in the terminal instead of the example's Next.js frontend:

  | Command | What it does |
  | --- | --- |
  | `pnpm lock address <preimage>` | Prints the hash-lock Lock Script, its `args` layout, and its address. |
  | `pnpm lock fund <preimage> <ckb>` | Sends CKB from the shared Pudge wallet to the hash-lock address. |
  | `pnpm lock unlock <lockPreimage> <witnessPreimage> <ckb> [to]` | Spends the hash-lock Cells, putting `witnessPreimage` in witness `0` and sending `<ckb>` to the Week 2 receiver wallet by default. Change goes back to the hash lock. Prints `ACCEPTED` with the transaction hash and Explorer link, or `REJECTED` with the node error and the script exit code. |
  | `pnpm lock inspect <txHash>` | Prints the `cell_deps`, inputs, outputs, and witnesses, and decodes the preimage from `WitnessArgs.lock`. |

  The CLI reads `deployment/scripts.json` and `deployment/system-scripts.json`, which `pnpm run deploy` writes. It targets Pudge by default and uses the Git-ignored keys in `testnet-wallet/`. With `--network devnet` it uses OffCKB accounts #0 and #1 instead.
- The example's `deploy.js` printed the full `offckb deploy` command line, including `--privkey 0x…`, so a testnet deploy log would have exposed the wallet key. It now redacts the key in that line and accepts `--privkey-file <path>`, so the key never appears on the command line or in the log.
- `SignerCkbScriptReadonly` in `@ckb-ccc/core` 1.12 does not implement `prepareTransaction`, and fee completion calls it. The CLI overrides it with a no-op because the hash lock needs no signature, and the witness is already set before the fee is calculated.

## Environment

- Node.js v26, pnpm 12, OffCKB 0.4.13, `@ckb-js-std/core` 0.1, `ckb-testtool` 0.1, `@ckb-ccc/core` 1.12, the public Pudge RPC at `https://testnet.ckb.dev`, and the shared wallet in `testnet-wallet/pudge.key`.

First run `cd week-04/work && pnpm install && pnpm build`. Then, from the repository root (each command saves its output to `evidence/`):

```bash
npm run week4:test      # mock tests: accepted and rejected
npm run week4:deploy    # deploy hash-lock.bc to Pudge
npm run week4:fund      # lock 300 CKB with the preimage "ckbuilder-week4"
npm run week4:reject    # unlock with a wrong preimage: rejected, exit code 11
npm run week4:accept    # unlock with the correct preimage: accepted
npm run week4:inspect   # inspect the accepted transaction
npm run week4:debug     # run the lock script of the accepted transaction in ckb-debugger
```

The CLI also runs directly: `node scripts/hash-lock-cli.js [--network devnet] address|fund|unlock|inspect …` from `week-04/work`.

## Evidence

All transactions are on the Pudge Testnet. Each section includes the terminal screenshot and the saved output in [`evidence/`](evidence/).

### Mock tests: accepted and rejected

`ckb-testtool` runs the bytecode in a mock transaction: the correct preimage returns `0`, and `Wrong secret` fails with exit code `11`. [Raw log](evidence/mock-test.log)

![Jest output showing both hash-lock mock tests passing](screenshot/mock-test.png)

```text
PASS tests/hash-lock.mock.test.ts
  hash-lock contract
    ✓ should execute successfully (266 ms)
    ✓ should reject an incorrect preimage with exit code 11 (302 ms)

Test Suites: 1 passed, 1 total
Tests:       2 passed, 2 total
Snapshots:   0 total
Time:        2.767 s, estimated 3 s
Ran all test suites matching /hash-lock.mock.test.ts|--runInBand/i.
```

### Deploy to Pudge

The private key is read from `testnet-wallet/pudge.key` and redacted in the log. [Raw log](evidence/deploy-testnet.log)

![Terminal showing hash-lock.bc deployed to the Pudge Testnet](screenshot/deploy-testnet.png)

```text
   🌐 Network: testnet
💻 Running: offckb deploy --network testnet --target dist --output deployment --privkey 0x<redacted>
   🌐 Network: testnet
   🔑 Using custom private key
contract hash-lock.bc deployed, tx hash: 0x39fdf78c812e5a1f395e336eb7b452c4296dd8ad3227797b5578a2f7f649a7f7
tx committed.
📍 Contract OutPoint: 0x39fdf78c812e5a1f395e336eb7b452c4296dd8ad3227797b5578a2f7f649a7f7:0
📍 ckb-js-vm OutPoint: 0x756fdaf0d1ba1d2e03dc13c71c967b24021bc054893a766ccee6879c468892d2:0
```

### Fund the hash lock

[Raw log](evidence/fund.log)

![Terminal showing 300 CKB locked to the hash-lock address in block 23323854](screenshot/fund.png)

```text
Preimage:          "ckbuilder-week4" (0x636b6275696c6465722d7765656b34)
blake2b(preimage): 0x2851fe86f6cdf1a69a3bcdcbbf41f835e6cac8628accb429b95346a92bce443f
Lock Script:
  code_hash: 0x3e9b6bead927bef62fcb56f0c79f4fbd1b739f32dd222beac10d346f2918bed7  (ckb-js-vm)
  hash_type: type
  args (67 bytes):
    [0..2)   0000 (ckb-js-vm flags)
    [2..34)  cd262cb39d9e83f63e5415a56a23982fb6ae79b993e3cf371c12fad71dd23519 (hash-lock.bc code hash)
    [34]     04 (hash type: data2)
    [35..67) 2851fe86f6cdf1a69a3bcdcbbf41f835e6cac8628accb429b95346a92bce443f (expected preimage hash)
Network: testnet
Address: ckt1qqlfk6l2mynmaa30edt0p3ulf773kuulxtwjy2l2cyxngmefrzldwqgqqrxjvt9nnk0g8a372s26263rnqhmdtnehxf78nehrsf044ca6g63jppg28lgdakd7xnf5w7dewl5r7p4um9vsc52ej6znw2ng65jhnjy8ul5xmds
Funder:  ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2hu2w9xzd308jeqle7y2cyaax3pxwqcmqmzgn78

Funding tx sent: 0xb2f7336f4624e517ca0cb7ffa1a489ed513084045bdf7582ce6f50ef029cc8dc
Explorer: https://testnet.explorer.nervos.org/transaction/0xb2f7336f4624e517ca0cb7ffa1a489ed513084045bdf7582ce6f50ef029cc8dc
Committed in block: 23323854
Hash-lock balance: 300 CKB (ckt1qqlfk6l2mynmaa30edt0p3ulf773kuulxtwjy2l2cyxngmefrzldwqgqqrxjvt9nnk0g8a372s26263rnqhmdtnehxf78nehrsf044ca6g63jppg28lgdakd7xnf5w7dewl5r7p4um9vsc52ej6znw2ng65jhnjy8ul5xmds)
```

### Rejected case: wrong preimage

`blake2b("wrong-preimage")` does not match `args[35..67]`, so the script returns `11` and the node refuses the transaction. [Raw log](evidence/unlock-reject.log)

![Terminal showing the node rejecting the unlock with script error code 11](screenshot/unlock-reject.png)

```text
Preimage:          "ckbuilder-week4" (0x636b6275696c6465722d7765656b34)
blake2b(preimage): 0x2851fe86f6cdf1a69a3bcdcbbf41f835e6cac8628accb429b95346a92bce443f
Lock Script:
  code_hash: 0x3e9b6bead927bef62fcb56f0c79f4fbd1b739f32dd222beac10d346f2918bed7  (ckb-js-vm)
  hash_type: type
  args (67 bytes):
    [0..2)   0000 (ckb-js-vm flags)
    [2..34)  cd262cb39d9e83f63e5415a56a23982fb6ae79b993e3cf371c12fad71dd23519 (hash-lock.bc code hash)
    [34]     04 (hash type: data2)
    [35..67) 2851fe86f6cdf1a69a3bcdcbbf41f835e6cac8628accb429b95346a92bce443f (expected preimage hash)
Network: testnet
Address: ckt1qqlfk6l2mynmaa30edt0p3ulf773kuulxtwjy2l2cyxngmefrzldwqgqqrxjvt9nnk0g8a372s26263rnqhmdtnehxf78nehrsf044ca6g63jppg28lgdakd7xnf5w7dewl5r7p4um9vsc52ej6znw2ng65jhnjy8ul5xmds

Witness preimage:  "wrong-preimage" (0x77726f6e672d707265696d616765)
blake2b(witness):  0xf076e8945c410164930adfda4cc0024f3a36c2b6aeeec4edece7b9bb23c7811e
Recipient:         ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqty20dphfsen9s6r26wwkmfwde9gjqh3sc6pftwp
Inputs: 1, outputs: 2

REJECTED by the node:
Client request error TransactionFailedToVerify: Verification failed Script(TransactionScriptError { source: Inputs[0].Lock, cause: ValidationFailure: see error code 11 on page https://nervosnetwork.github.io/ckb-script-error-codes/by-type-hash/3e9b6bead927bef62fcb56f0c79f4fbd1b739f32dd222beac10d346f2918bed7.html#11 })

Script exit code: 11
```

### Accepted case: correct preimage

[Raw log](evidence/unlock-accept.log)

![Terminal showing the unlock transaction committed in block 23323896](screenshot/unlock-accept.png)

```text
Preimage:          "ckbuilder-week4" (0x636b6275696c6465722d7765656b34)
blake2b(preimage): 0x2851fe86f6cdf1a69a3bcdcbbf41f835e6cac8628accb429b95346a92bce443f
Lock Script:
  code_hash: 0x3e9b6bead927bef62fcb56f0c79f4fbd1b739f32dd222beac10d346f2918bed7  (ckb-js-vm)
  hash_type: type
  args (67 bytes):
    [0..2)   0000 (ckb-js-vm flags)
    [2..34)  cd262cb39d9e83f63e5415a56a23982fb6ae79b993e3cf371c12fad71dd23519 (hash-lock.bc code hash)
    [34]     04 (hash type: data2)
    [35..67) 2851fe86f6cdf1a69a3bcdcbbf41f835e6cac8628accb429b95346a92bce443f (expected preimage hash)
Network: testnet
Address: ckt1qqlfk6l2mynmaa30edt0p3ulf773kuulxtwjy2l2cyxngmefrzldwqgqqrxjvt9nnk0g8a372s26263rnqhmdtnehxf78nehrsf044ca6g63jppg28lgdakd7xnf5w7dewl5r7p4um9vsc52ej6znw2ng65jhnjy8ul5xmds

Witness preimage:  "ckbuilder-week4" (0x636b6275696c6465722d7765656b34)
blake2b(witness):  0x2851fe86f6cdf1a69a3bcdcbbf41f835e6cac8628accb429b95346a92bce443f
Recipient:         ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqty20dphfsen9s6r26wwkmfwde9gjqh3sc6pftwp
Inputs: 1, outputs: 2

ACCEPTED: unlock tx sent: 0xd34aff28ca07458b98c67899de736730e753117a986b34b7a8c5fbd768260bb3
Explorer: https://testnet.explorer.nervos.org/transaction/0xd34aff28ca07458b98c67899de736730e753117a986b34b7a8c5fbd768260bb3
Committed in block: 23323896
Recipient balance: 300 CKB
```

### Inspect the accepted transaction

The two `cell_deps` are the ckb-js-vm Cell (`0x756fdaf0…#0`) and the `hash-lock.bc` Cell from the deploy (`0x39fdf78c…#0`). Witness `0` is a 35-byte `WitnessArgs` whose `lock` field is the preimage. [Raw log](evidence/inspect-accept.log)

![Terminal showing the cell deps, inputs, outputs and the preimage witness](screenshot/inspect-accept.png)

```text
Transaction 0xd34aff28ca07458b98c67899de736730e753117a986b34b7a8c5fbd768260bb3 (testnet)
Status: committed, block: 23323896
cell_deps:
  #0 0x756fdaf0d1ba1d2e03dc13c71c967b24021bc054893a766ccee6879c468892d2#0 (code)
  #1 0x39fdf78c812e5a1f395e336eb7b452c4296dd8ad3227797b5578a2f7f649a7f7#0 (code)
inputs:
  #0 0xb2f7336f4624e517ca0cb7ffa1a489ed513084045bdf7582ce6f50ef029cc8dc#0  300 CKB  lock.args=0x0000cd262cb39d9e83f63e5415a56a23982fb6ae79b993e3cf371c12fad71dd23519042851fe86f6cdf1a69a3bcdcbbf41f835e6cac8628accb429b95346a92bce443f
outputs:
  #0 100 CKB  lock.code_hash=0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8  lock.args=0x6453da1ba6199961a1ab4e75b6973725448178c3
  #1 199.99999501 CKB  lock.code_hash=0x3e9b6bead927bef62fcb56f0c79f4fbd1b739f32dd222beac10d346f2918bed7  lock.args=0x0000cd262cb39d9e83f63e5415a56a23982fb6ae79b993e3cf371c12fad71dd23519042851fe86f6cdf1a69a3bcdcbbf41f835e6cac8628accb429b95346a92bce443f
witnesses:
  #0 0x230000001000000023000000230000000f000000636b6275696c6465722d7765656b34  lock=0x636b6275696c6465722d7765656b34 ("ckbuilder-week4")
```

### Script execution with `offckb debug`

[Raw log](evidence/debug-accept.log)

![ckb-debugger output showing the hash-lock script returning 0](screenshot/debug-accept.png)

```text
Transaction 0xd34aff28ca07458b98c67899de736730e753117a986b34b7a8c5fbd768260bb3 not found in local cache, fetching from https://testnet.ckb.dev ..
=== Input[0].Lock ===

Script log: [DEBUG] hash-lock script loaded: "0x780000001000000030000000310000003e9b6bead927bef62fcb56f0c79f4fbd1b739f32dd222beac10d346f2918bed701430000000000cd262cb39d9e83f63e5415a56a23982fb6ae79b993e3cf371c12fad71dd23519042851fe86f6cdf1a69a3bcdcbbf41f835e6cac8628accb429b95346a92bce443f"
Run result: 0
All cycles: 13085228(12.5M)
```

## Week 5 application: on-chain notes

I will build a small **data storage tool** that saves text notes in Cell data on the Pudge Testnet.

1. **Write.** The user enters a note. The app encodes it as UTF-8, builds a transaction with one output whose `outputs_data` is the note and whose lock is the user's secp256k1 lock, and sets the capacity to 61 CKB plus 1 CKB for each byte of data.
2. **Send.** The app completes the inputs and fee with CCC, signs, sends, and waits for the transaction to be committed. It shows the transaction hash and the new Cell's OutPoint.
3. **Read.** Given an OutPoint, the app fetches the live Cell and decodes its data back to text. It can also list every live note Cell under the user's lock.
4. **Delete.** Spending the note Cell back to the user returns its CKB capacity, which shows that storage on CKB is paid for by locking up CKB.

It reuses the store-data code from Week 2. Fiber and Perun are not needed because this is not a payment application.

## Challenges

- `offckb deploy` asks for confirmation before it deploys. Without a terminal it failed with `User force closed the prompt`, and piping `yes` into it made the prompt redraw thousands of times, which produced a 10 MB log. `deploy.js` now passes `--yes` through to `offckb deploy`, and I stripped the redraws from the saved log.
- pnpm blocks dependency build scripts by default. Installing required approving `esbuild`, `secp256k1`, and `unrs-resolver`, which are now listed under `allowBuilds` in `work/pnpm-workspace.yaml`.
- On the devnet, an unlock of 50 CKB was rejected with `InsufficientCellCapacity`, not by the lock. A Cell with a secp256k1 lock needs at least 61 CKB, so a transaction can be rejected for reasons unrelated to its scripts.

## Next week

Build the on-chain notes application with entry, send, and read support, a setup README, a demo screenshot, and a transaction created by the application.
