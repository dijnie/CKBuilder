# Builder Track Weekly Report — Week 6

**Name:** dijnie

**Practice date:** December 24, 2026

## Courses and resources

- [Intro to Script](https://docs.nervos.org/docs/script/intro-to-script)
- [Debug Scripts](https://docs.nervos.org/docs/script/debug-script)
- [Syscalls for Script](https://docs.nervos.org/docs/script/syscalls-for-script), [VM Cycle Limits](https://docs.nervos.org/docs/script/vm-cycle-limits), and [Common Script Error Codes](https://docs.nervos.org/docs/script/common-script-error-code)
- [ckb-js-vm](https://docs.nervos.org/docs/script/js/js-vm) and the [`@ckb-js-std/core` source](https://github.com/nervosnetwork/ckb-js-vm/tree/main/packages/core/src)

## Key learnings

- **Which scripts run.** CKB runs the Lock Script of every input, and the Type Script of every input and every output. It never runs the Lock Script of an output. The Week 4 hash lock therefore only ran when its Cell was spent. A Type Script also runs when a Cell is created, so it can check new data before it reaches the chain.
- **Script groups.** All Cells in a transaction that carry exactly the same script (`code_hash`, `hash_type`, `args`) form one group, and the script runs **once per group**, not once per Cell. A script must loop over `SOURCE_GROUP_INPUT` and `SOURCE_GROUP_OUTPUT` itself. The test "two proofs in one transaction" shows one run with `2 group output(s)`. The test "checks every output in the group" shows that a bad second output is caught even when the first is valid.
- **Create, update, and destroy are read from the group.** A group with only outputs creates Cells. A group with only inputs destroys them. A group with both updates them. `proof-type` allows the first two and rejects the third, so a proof can be reclaimed but never edited. A Lock Script cannot enforce this rule, because it never sees the outputs.
- **Error source.** The node names the failing group by the first Cell in it. The malformed proofs fail at `Outputs[0].Type`. The modification fails at `Inputs[0].Type`, because the group's first Cell is the spent proof.
- **Exit codes.** `0` means success, and any other value rejects the whole transaction. CKB syscall errors already use codes 1 to 9, for example `1` (`INDEX_OUT_OF_BOUND`) and `2` (`ITEM_MISSING`). `proof-type` therefore uses codes 10 to 14.
- **A rejected transaction leaves nothing to fetch.** It never enters a block, so `get_transaction` and `offckb debug --tx-hash` cannot find it. To replay it, the CLI writes a **mock transaction** at the moment of rejection. The mock contains the transaction plus every Cell it reads (inputs, cell deps, and the Cells inside the secp256k1 dep group), and `ckb-debugger --tx-file` runs it offline.
- **Three ways to see a script's output.** `log.debug` and `log.error` call the `ckb_debug` syscall. Their output appears in `ckb-testtool`, in `ckb-debugger`, and in the node log when the logger filter includes `ckb-script=debug`. The OffCKB devnet already sets `filter = "info,ckb-script=debug"`. The public Pudge RPC exposes no logs, so node-log evidence has to come from the devnet.
- **Cycles.** A secp256k1 lock costs about 1.6M cycles. `proof-type` costs about 12.1M to 12.7M cycles whether it accepts or rejects, so nearly all of the cost is starting the QuickJS interpreter, not the checks. The devnet's tx pool uses `max_tx_verify_cycles = 70_000_000` from `ckb.toml`. This is a node policy limit, separate from the consensus limit `max_block_cycles`. With `--max-cycles 5000000` the same script stops with `max cycles exceeded`.

## Practical progress

I wrote **`proof-type`**, a Type Script in TypeScript for ckb-js-vm that enforces the Week 5 proof data format: the `ckbproof` marker, a 32-byte SHA-256, and a label of at most 64 bytes of valid UTF-8. The project structure is reused from Week 4.

- [`work/contracts/proof-type/src/index.ts`](work/contracts/proof-type/src/index.ts) is the contract. It reads the group's input and output data with `HighLevel.QueryIter`, rejects updates, checks every output, and logs its decision.

  | Code | Rejected when |
  | --- | --- |
  | 10 | Data is shorter than marker + 32-byte hash |
  | 11 | Data does not start with `ckbproof` |
  | 12 | Label is longer than 64 bytes |
  | 13 | Label is not valid UTF-8 (strict: no overlong forms or surrogates) |
  | 14 | The transaction spends a proof and creates a proof (modification) |

- [`work/tests/proof-type.mock.test.ts`](work/tests/proof-type.mock.test.ts) has 10 offline tests in `ckb-testtool`: four accepted cases (create, two proofs in one group, empty and exactly-64-byte labels, destroy) and six rejected cases.
- [`work/scripts/proof-type-cli.js`](work/scripts/proof-type-cli.js) runs on Pudge or on the devnet (`--network devnet`). It can `certify` an image, send a `bad` proof (`short`, `marker`, `long-label`, `utf8`), `modify` or `destroy` a proof, `inspect` a transaction, and `dump` a committed transaction as a mock. When the node rejects a transaction, the CLI prints the exit code and the failing group, and writes a mock transaction to `evidence/`.
- [`work/scripts/devnet-run.sh`](work/scripts/devnet-run.sh) runs every case on the devnet in one go.
- A proof with this Type Script needs **181 CKB** instead of 113 CKB: 8 (capacity) + 53 (lock) + 68 (type: 32 + 1 + 35 bytes of ckb-js-vm args) + 52 (data). The Week 5 app does not list these proofs, because it only searches for proof Cells without a Type Script. The Week 5 app is left unchanged.

Pudge Testnet transactions:

| Step | Transaction | Block | Result |
| --- | --- | --- | --- |
| Deploy `proof-type.bc` | [`0xa625c2cd…da1821fd`](https://testnet.explorer.nervos.org/transaction/0xa625c2cd816f6a06cc5e66a13ae58c354e675662c28d6aac779e587cda1821fd) | 23,492,882 | 29,177 CKB code Cell (29,116 bytes of bytecode). Fee 29,580 shannons. |
| Certify `original.png` with `proof-type` | [`0x87458dfa…cc411b71`](https://testnet.explorer.nervos.org/transaction/0x87458dfa31df51dc28d509058a0166807ac701ae58780f0c7d77c5c9cc411b71) | 23,492,887 | 181 CKB proof Cell with Type Script. Fee 723 shannons. Type Script run: 12,705,603 cycles. |
| 4 malformed proofs | not on chain | — | Rejected with codes 10, 11, 12, 13 at `Outputs[0].Type` |
| Modify the proof's label | not on chain | — | Rejected with code 14 at `Inputs[0].Type`. The proof stays live. |

Devnet: certify `0x426bc4d3…e8d99246` (block 4,761) and destroy `0x5866c9b8…934d0f45` were accepted. The same four malformed proofs and the modification were rejected with the same codes.

## Environment

- Node.js v26, pnpm 12, OffCKB 0.4.13 (devnet CKB 0.208.0), `ckb-debugger` 1.1.2, `@ckb-js-std/core` 0.1, `ckb-testtool` 0.1, `@ckb-ccc/core` 1.5 (contract project), the public Pudge RPC at `https://testnet.ckb.dev`, and the shared wallet in `testnet-wallet/pudge.key`.

First install the contract project:

```bash
cd week-06/work && pnpm install && cd ../..
```

From the repository root:

```bash
npm run week6:test            # build proof-type.bc and run the 10 mock tests

# Devnet (start `offckb node` in another terminal first)
npm run week6:devnet-deploy   # deploy proof-type.bc to the devnet
npm run week6:devnet          # certify, 4 bad proofs, modify, destroy
npm run week6:node-log        # the proof-type lines from the devnet node log

# Pudge Testnet
npm run week6:deploy          # deploy proof-type.bc (about 29,177 CKB, only once)
npm run week6:certify         # certify original.png with the Type Script (181 CKB)
npm run week6:inspect         # inspect the certify transaction
npm run week6:debug-accept    # replay the certify transaction with offckb debug
npm run week6:reject          # send 4 malformed proofs: all rejected
npm run week6:debug-reject    # replay the 4 rejected transactions in ckb-debugger
npm run week6:modify          # try to change the proof's label: rejected with 14
npm run week6:debug-modify    # replay the rejected modification
npm run week6:cycles          # the same script under a 5M cycle limit
```

The reject, modify, and debug commands change nothing on chain and can be run again. Running `week6:deploy` or `week6:certify` again creates a new transaction and overwrites its log.

## Evidence

### Mock tests

[Raw log](evidence/mock-test.log)

![Jest output showing the 10 proof-type mock tests passing](screenshot/mock-test.png)

```text
PASS tests/proof-type.mock.test.ts
  proof-type contract
    ✓ accepts a new proof
    ✓ accepts two proofs in one transaction (one script group)
    ✓ accepts an empty label and a 64-byte UTF-8 label
    ✓ accepts destroying a proof
    ✓ rejects data shorter than marker + hash with code 10
    ✓ rejects a wrong marker with code 11
    ✓ rejects a 65-byte label with code 12
    ✓ rejects a label that is not UTF-8 with code 13
    ✓ rejects modifying a proof with code 14
    ✓ checks every output in the group, not only the first

Tests:       10 passed, 10 total
```

### Deploy to Pudge

[Raw log](evidence/deploy-testnet.log). The private key is redacted in the command line.

![Terminal showing proof-type.bc deployed to the Pudge Testnet](screenshot/deploy-testnet.png)

### A transaction that invokes the Type Script

[Raw log](evidence/certify.log) · [Inspect](evidence/inspect-certify.log)

![CKB Explorer showing the certify transaction: block 23,492,887, fee 723 shannons, 14,352,163 cycles, and the 181 CKB proof Cell as output 0](screenshot/explorer-certify.png)

The Explorer reports 14,352,163 cycles, which is exactly 1,646,560 + 12,705,603: one secp256k1 lock run plus one `proof-type` run. Both inputs carry the same lock, so they form one script group and the lock runs once, even though `offckb debug` below prints it for each input.

```text
Type Script (proof-type):
  code_hash: 0x3e9b6bead927bef62fcb56f0c79f4fbd1b739f32dd222beac10d346f2918bed7  (ckb-js-vm)
  hash_type: type
  args:      0x0000e4886bf704383188028aae6759a2f36881a5a6d2ec666dbbe5fa48c97a38a59604
    [0..2)   0000 (ckb-js-vm flags)
    [2..34)  e4886bf704383188028aae6759a2f36881a5a6d2ec666dbbe5fa48c97a38a596 (proof-type.bc code hash)
    [34]     04 (hash type: data2)

Data:      52 bytes: marker "ckbproof", hash 0xee69c5d4f1fedd32d81371eae23d2d83477f65bef11898062d76d26348d98eda, label "original.png"
Capacity:  181 CKB (minimum for lock + type + data)

ACCEPTED: tx sent: 0x87458dfa31df51dc28d509058a0166807ac701ae58780f0c7d77c5c9cc411b71
Committed in block: 23492887
```

Output `#0` on the Explorer. Its Type Script is the ckb-js-vm interpreter (`code_hash 0x3e9b6bea…`, `hash_type type`), and its `args` point to `proof-type.bc`. Its Lock Script is the wallet's ordinary secp256k1 lock.

![Explorer Cell Info for output 0: the proof-type Type Script](screenshot/explorer-type-script.png)

![Explorer Cell Info for output 0: the secp256k1 Lock Script of the wallet](screenshot/explorer-lock-script.png)

![Explorer Data tab for output 0 showing the 52-byte proof with the ckbproof marker, image hash and original.png label](screenshot/explorer-data.png)

The transaction has three cell deps: the ckb-js-vm interpreter, `proof-type.bc`, and the secp256k1 dep group for the wallet's lock.

### Execution log of the accepted transaction

`offckb debug` fetches the committed transaction from Pudge and runs every script group. [Raw log](evidence/debug-accept.log)

![offckb debug output with the proof-type log lines and Run result 0](screenshot/debug-accept.png)

```text
=== Input[0].Lock ===
Run result: 0
All cycles: 1646560(1.6M)
=== Input[1].Lock ===
Run result: 0
All cycles: 1646560(1.6M)
=== Output[0].Type ===
Script log: [DEBUG] proof-type: 0 group input(s), 1 group output(s)
Script log: [DEBUG] proof-type: group output #0 ok, 12-byte label
Run result: 0
All cycles: 12705603(12.1M)
```

### Failure cases: malformed proofs

[Raw log](evidence/reject.log)

![Terminal showing a malformed proof rejected by the Pudge node with error code 12](screenshot/reject.png)

```text
Malformed proof (long-label): 105 bytes: marker "ckbproof", hash 0xee69c5d4…48d98eda, label "xxxx…" (65 bytes)

REJECTED by the node:
Client request error TransactionFailedToVerify: Verification failed Script(TransactionScriptError { source: Outputs[0].Type, cause: ValidationFailure: see error code 12 on page https://nervosnetwork.github.io/ckb-script-error-codes/by-type-hash/3e9b6bea….html#12 })

Script exit code: 12 (label longer than 64 bytes)
Failing script group: Outputs[0].Type
Mock transaction for ckb-debugger: ../evidence/testnet-bad-long-label.mock.json
```

The four rejected transactions replayed from their mock files. [Raw log](evidence/debug-reject.log)

![ckb-debugger replaying the four rejected transactions with Run results 10 to 13](screenshot/debug-reject.png)

```text
=== short
Script log: [ERROR] proof-type: group output #0 (24 bytes): data is shorter than marker + 32-byte hash
Run result: 10
=== marker
Script log: [ERROR] proof-type: group output #0 (52 bytes): data does not start with "ckbproof"
Run result: 11
=== long-label
Script log: [ERROR] proof-type: group output #0 (105 bytes): label is longer than 64 bytes
Run result: 12
=== utf8
Script log: [ERROR] proof-type: group output #0 (43 bytes): label is not valid UTF-8
Run result: 13
```

### Failure case: modifying a proof

[Raw log](evidence/modify.log) · [Debugger](evidence/debug-modify.log)

![Rejected modification with error code 14 at Inputs[0].Type](screenshot/modify.png)

![ckb-debugger replaying the rejected modification with Run result 14](screenshot/debug-modify.png)

```text
Spending proof 0x87458dfa…cc411b71:0: 52 bytes: … label "original.png"
New data: 51 bytes: … label "renamed.png"

REJECTED by the node:
… TransactionScriptError { source: Inputs[0].Type, cause: ValidationFailure: see error code 14 … }

$ ckb-debugger --tx-file ../evidence/testnet-modify.mock.json --cell-index 0 --cell-type input --script-group-type type
Script log: [DEBUG] proof-type: 1 group input(s), 1 group output(s)
Script log: [ERROR] proof-type: proofs cannot be modified (1 in, 1 out)
Run result: 14
```

### Node log on the devnet

The devnet node prints the script's `ckb_debug` output for accepted and rejected transactions. [Devnet run](evidence/devnet.log) · [Node log](evidence/devnet-node.log)

![Devnet node log showing proof-type DEBUG and ERROR lines](screenshot/devnet-node.png)

```text
ckb_script::verify  script group: Byte32(0x1e0200d8…544eb238) DEBUG OUTPUT: [DEBUG] proof-type: 0 group input(s), 1 group output(s)
ckb_script::verify  script group: Byte32(0x1e0200d8…544eb238) DEBUG OUTPUT: [ERROR] proof-type: group output #0 (24 bytes): data is shorter than marker + 32-byte hash
…
ckb_script::verify  script group: Byte32(0x1e0200d8…544eb238) DEBUG OUTPUT: [ERROR] proof-type: proofs cannot be modified (1 in, 1 out)
ckb_script::verify  script group: Byte32(0x1e0200d8…544eb238) DEBUG OUTPUT: [DEBUG] proof-type: 1 group input(s), 0 group output(s)
ckb_script::verify  script group: Byte32(0x1e0200d8…544eb238) DEBUG OUTPUT: [DEBUG] proof-type: destroying 1 proof(s)
```

The `Byte32` is the hash of the Type Script, which identifies the script group.

### Cycle limit

[Raw log](evidence/cycles.log)

![ckb-debugger stopping the script with max cycles exceeded](screenshot/cycles.png)

```text
=== default limit
Run result: 12
All cycles: 12665379(12.1M)

=== --max-cycles 5000000
Run result: cycles error: max cycles exceeded
```

## Challenges

- **No hash for a failed transaction.** My first plan was to replay the failure cases with `offckb debug --tx-hash`, like the accepted case in Week 4. A rejected transaction never reaches the chain, so there is nothing to fetch. I added a mock-transaction writer to the CLI. It also has to include the Cells inside the secp256k1 dep group, otherwise `ckb-debugger` cannot run the lock.
- **Running once per group.** The Week 4 hash lock read only index 0 of its group. For `proof-type`, a transaction that creates two proofs would have its second proof skipped by the same approach, so the contract iterates the whole group, and a test checks that a bad second output is caught.
- **The trade-off of "no modification".** The rule is checked per group, so a single transaction cannot destroy one proof and create another one either. Such a transaction is rejected with code 14. Proofs can still be created and destroyed in separate transactions, which keeps the rule simple.
- **Logs on Pudge.** The public RPC does not expose a node log, so the `ckb-script=debug` evidence comes from the OffCKB devnet. On Pudge the script's log lines come from `offckb debug` and `ckb-debugger`.
- **`--pprof`.** The Debug Scripts page describes `ckb-debugger --pprof` for flame graphs, but `ckb-debugger` 1.1.2 rejects that option, so I measured cycles with `--max-cycles` instead.

## Next week

Study **Molecule** and **Type ID**. Encode and decode a data structure, then trace how `code_hash`, `hash_type`, and Type ID affect code lookup and upgrades. `proof-type` is deployed with `hash_type data2`, so a new build gets a new code hash and existing proofs keep pointing to the old code. Type ID is the way to make it upgradable.
