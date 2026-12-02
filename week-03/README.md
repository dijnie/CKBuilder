# Builder Track Weekly Report — Week 3

**Name:** dijnie

**Practice date:** December 2, 2026

## Courses and resources

- [Create a Fungible Token](https://docs.nervos.org/docs/dapp/create-token)
- [RFC 0052: Extensible UDT (xUDT)](https://github.com/nervosnetwork/rfcs/blob/master/rfcs/0052-extensible-udt/0052-extensible-udt.md)
- [Create a DOB](https://docs.nervos.org/docs/dapp/create-dob)
- [Spore Protocol](https://docs.spore.pro/)
- [CCC SDK](https://github.com/ckb-devrel/ccc) and [`@ckb-ccc/spore`](https://www.npmjs.com/package/@ckb-ccc/spore)

## Key learnings

### Fungible token (xUDT)

- A fungible token on CKB is a set of ordinary Cells that share one Type Script. For xUDT the Type Script has `code_hash 0x25c29dc3…6c0975bb` and `hash_type type`, and its `args` contain the owner's Lock Script hash (32 bytes) followed by 4 flag bytes. I used flags `00000000`. The token's identity is the hash of this Type Script: `0x98ede396…0988408f`. Any Cell whose type hash matches that value holds this token.
- The token amount is stored in the Cell's data as a 16-byte little-endian `u128`:
  - 1,000,000 = `0x40420f00000000000000000000000000`
  - 250,000 = `0x90d00300000000000000000000000000`
  - 750,000 = `0xb0710b00000000000000000000000000`
- The xUDT script enforces two rules:
  - **Owner mode:** If any input Cell uses the owner's Lock Script (the lock whose hash is in `args`), the transaction may create new tokens. The mint transaction spent a plain CKB Cell from the shared Pudge wallet, which is the owner, so creating 1,000,000 units from nothing was valid.
  - **Normal mode:** Without owner mode, the total token amount in the outputs must not exceed the total in the inputs. The transfer had 1,000,000 units in and 250,000 + 750,000 units out.
- A token Cell needs **146 CKB** of capacity: 8 bytes for `capacity`, 53 bytes for the secp256k1 Lock Script, 69 bytes for the xUDT Type Script (32 `code_hash` + 1 `hash_type` + 36 `args`), and 16 bytes of data. A token transfer therefore also moves CKB, because each new token Cell must be backed by 146 CKB.
- Both transactions have two `cell_deps`. The first is the xUDT code Cell (`0xbf6fb538…9d337f5f#0`, `dep_type code`), which runs the Type Script. The second is the secp256k1 `dep_group` used in Week 2, which runs the Lock Script.
- The transfer used two inputs. Input `#0` is the minted token Cell, which supplies the tokens and 146 CKB. The two new token Cells need 292 CKB, so CCC's `completeInputsByCapacity` added the CKB change Cell from the mint (`#1`) to pay the rest and the fee. To build the transfer, `completeInputsByUdt` collects the token inputs, and the script adds a token change output for the difference between the input and output amounts.
- The Week 3 transactions continue the Week 2 chain of Cells. The mint transaction spent output `#1` of the Week 2 store-data transaction, and the transfer spent both outputs of the mint.

### DOB (Spore)

- A DOB (Digital Object) is a Spore Cell. Its content is stored entirely on chain, and the Spore Type Script makes that content immutable. After creation, the Cell can only be transferred or melted.
- The Spore Type Script has `code_hash 0x685a6021…02130a0d` and `hash_type data1`, so it points to one exact version of the Spore code by data hash. Its `args` is the **Spore id**: a Type ID computed from the transaction's first input and the output index, which makes the id unique. The id `0xadf463d5…4532464f` was already known when the transaction was built, before it was sent.
- The Cell data is a Molecule table `SporeData { content_type: Bytes, content: Bytes, cluster_id: BytesOpt }`. The 229 bytes break down as follows:

  | Bytes | Value | Meaning |
  | --- | --- | --- |
  | 0–3 | `e5000000` | Total size: 229 |
  | 4–15 | `10000000` `1d000000` `e5000000` | Field offsets: 16, 29, 229 |
  | 16–28 | `09000000` + `696d6167652f706e67` | `content_type`: length 9, `image/png` |
  | 29–228 | `c4000000` + `89504e47…` | `content`: length 196, the PNG file |
  | — | offset 229 = total size | `cluster_id`: none |

- A Spore Cell needs **355 CKB** of capacity: 8 bytes for `capacity`, 53 bytes for the Lock Script, 65 bytes for the Spore Type Script (32 `code_hash` + 1 `hash_type` + 32 `args`), and 229 bytes of data. Because 1 CKB backs 1 byte, the cost grows with the size of the content. That is why I used a 196-byte, 16×16 PNG.
- The transaction has two `cell_deps`: the Spore code Cell (`0x5e8d2a51…7d9d5a1f#0`) and the secp256k1 `dep_group`. It has **two witnesses**. One holds the secp256k1 signature. The other is a 281-byte Cobuild `WitnessLayout` (union id `0xff000001`, `SighashAll`) that `createSpore` adds to carry the create-Spore action for the Spore v2 script.
- CCC's `findSpore` locates the live Cell by its Spore Type Script and decodes the `SporeData`. The decoded content had the same SHA-256 as the source file, and the bytes saved from the chain ([`evidence/dob-content.png`](evidence/dob-content.png)) are byte-for-byte identical to [`work/assets/ckbuilder-dob.png`](work/assets/ckbuilder-dob.png).
- The official tutorial uses the older `@spore-sdk/core` (Lumos) library and always labels content as `image/jpeg`. I used `@ckb-ccc/spore` 1.6.0, the release built on the same `@ckb-ccc/core` 1.14 as the other scripts, and labeled the content `image/png`.

### What each Cell stores

| Cell | Lock | Type | Data |
| --- | --- | --- | --- |
| Token Cell | Holder's secp256k1 lock | xUDT, `args` = owner lock hash + flags | `u128` amount, 16 bytes |
| DOB Cell | Owner's secp256k1 lock | Spore, `args` = Spore id | Molecule `SporeData` with content type and content |
| Change Cell | Owner's secp256k1 lock | none | empty |

## Practical progress

- **Mint.** Minted 1,000,000 units of the xUDT token to the shared Pudge wallet. The [mint transaction](https://testnet.explorer.nervos.org/transaction/0x84008871c693365879770465c1db12a52ed7e813c11de06b329a4c5235b5ca62) was committed in block **23,255,201**. It had 1 input of 108,086.99995653 CKB and 2 outputs: the 146 CKB token Cell and 107,940.99995047 CKB of change. The fee was 606 shannons, and the estimated cost was **1,651,536 cycles**.
- **Transfer.** Sent 250,000 units to the Week 2 receiver wallet. The [transfer transaction](https://testnet.explorer.nervos.org/transaction/0x803096b90064727153a59985cb4f3bd3d1bf6fd2a9a74bf0b6fe57193645a6e5) was committed in block **23,255,213**. It had 2 inputs and 3 outputs: a 146 CKB token Cell for the receiver holding 250,000 units, a 146 CKB token change Cell for the owner holding 750,000 units, and 107,794.99994183 CKB of change. The fee was 864 shannons, and the estimated cost was **1,637,089 cycles**.
- **Balances.** `token-balance.js` searches the indexer for Cells that have the wallet's lock and the token's Type Script, and adds up the `u128` amounts. After the mint it reported 1,000,000 for the owner and 0 for the receiver. After the transfer it reported 750,000 and 250,000, with one Cell for each wallet.
- **RPC inspection.** The Week 2 inspector, run as `week3:inspect`, now prints the full Type Script (`code_hash`, `hash_type`, `args`) for each output, so the xUDT owner args are visible in the raw `get_transaction` output.
- **Create a DOB.** Stored the 196-byte PNG as a DOB. The [DOB transaction](https://testnet.explorer.nervos.org/transaction/0x00cfe75960d6c1962e06dab712e304f947475e0665faca0dbcb5f907f7c3152a) was committed in block **23,256,011**. It had 1 input of 107,794.99994183 CKB (the CKB change from the token transfer) and 2 outputs: the 355 CKB Spore Cell and 107,439.99993079 CKB of change. The fee was 1,104 shannons, and the estimated cost was **1,770,195 cycles**.
- **Read the DOB with CCC.** `read-dob.js` found the Spore by id, decoded `content_type: image/png`, 196 bytes of content starting with the PNG signature `0x89504e47`, and no cluster. It confirmed that the content hash matches the source file.

## Environment

- Node.js, `@ckb-ccc/core` 1.14, `@ckb-ccc/spore` 1.6.0, the public Pudge RPC at `https://testnet.ckb.dev`, the shared wallet in `testnet-wallet/pudge.key` as the token owner, and the Week 2 receiver wallet in `testnet-wallet/receiver.key`. Git ignores both key files. [Scripts](work/README.md)

From the repository root:

```bash
npm ci
npm run week3:mint                 # add -- --amount <units> to override 1000000
npm run week3:balance
npm run week3:transfer             # add -- --amount <units> --to <ckt1…> to override
npm run week3:inspect -- <tx_hash>
npm run week3:dob-create           # add -- --file <path> --type <mime> to store other content
npm run week3:dob-read -- <spore_id>
```

## Evidence

All transactions are on the Pudge Testnet. Each section below includes the terminal screenshot and the saved output in [`evidence/`](evidence/).

### Mint the token

Creates one token Cell holding 1,000,000 units. Output `0` is the token Cell and output `1` is the CKB change. [Raw log](evidence/mint.log)

![Terminal showing the xUDT mint transaction committed in block 23255201](screenshot/mint.png)

```text
> ckbuilder@1.0.0 week3:mint
> node week-03/work/scripts/issue-token.js

Owner address: ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2hu2w9xzd308jeqle7y2cyaax3pxwqcmqmzgn78
Owner lock hash: 0xcfb73d966485ff30d5b7e46feb338d80f22da9b9d198851bb11001acfe1d35bb
xUDT type code_hash: 0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb hash_type: type
xUDT type args: 0xcfb73d966485ff30d5b7e46feb338d80f22da9b9d198851bb11001acfe1d35bb00000000
Token id (type script hash): 0x98ede396b40f15900e9385151f0128fc53e06e7b06dcd539d00d53aa0988408f
Mint amount: 1000000
Inputs: 1, outputs: 2, cell_deps: 2
Token cell capacity: 146 CKB
Token cell data: 0x40420f00000000000000000000000000
Estimated cycles: 1651536
Issue-token transaction sent: 0x84008871c693365879770465c1db12a52ed7e813c11de06b329a4c5235b5ca62
Testnet Explorer: https://testnet.explorer.nervos.org/transaction/0x84008871c693365879770465c1db12a52ed7e813c11de06b329a4c5235b5ca62
Committed in block: 23255201
Owner token balance: 1000000 (1 cell)
Inspect with: npm run week3:inspect -- 0x84008871c693365879770465c1db12a52ed7e813c11de06b329a4c5235b5ca62
```

### Balance after mint

[Raw log](evidence/balance-after-mint.log)

![Terminal showing the owner holding 1000000 token units and the receiver holding none](screenshot/balance-after-mint.png)

```text
> ckbuilder@1.0.0 week3:balance
> node week-03/work/scripts/token-balance.js

Token id: 0x98ede396b40f15900e9385151f0128fc53e06e7b06dcd539d00d53aa0988408f
owner: 1000000 token units in 1 cell(s) — ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2hu2w9xzd308jeqle7y2cyaax3pxwqcmqmzgn78
receiver: 0 token units in 0 cell(s) — ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqty20dphfsen9s6r26wwkmfwde9gjqh3sc6pftwp
```

### Transfer the token

Sends 250,000 units to the receiver. Output `0` goes to the receiver, output `1` is the token change, and output `2` is the CKB change. [Raw log](evidence/transfer.log)

![Terminal showing the token transfer transaction committed in block 23255213](screenshot/transfer.png)

```text
> ckbuilder@1.0.0 week3:transfer
> node week-03/work/scripts/transfer-token.js

From: ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2hu2w9xzd308jeqle7y2cyaax3pxwqcmqmzgn78
To:   ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqty20dphfsen9s6r26wwkmfwde9gjqh3sc6pftwp
Token id: 0x98ede396b40f15900e9385151f0128fc53e06e7b06dcd539d00d53aa0988408f
Sender token balance before: 1000000
Inputs: 2, outputs: 3
  output 0: 146 CKB, token 250000
  output 1: 146 CKB, token 750000
  output 2: 107794.99994183 CKB
Estimated cycles: 1637089
Token transfer sent: 0x803096b90064727153a59985cb4f3bd3d1bf6fd2a9a74bf0b6fe57193645a6e5
Testnet Explorer: https://testnet.explorer.nervos.org/transaction/0x803096b90064727153a59985cb4f3bd3d1bf6fd2a9a74bf0b6fe57193645a6e5
Committed in block: 23255213
Sender token balance after: 750000
Receiver token balance after: 250000
Inspect with: npm run week3:inspect -- 0x803096b90064727153a59985cb4f3bd3d1bf6fd2a9a74bf0b6fe57193645a6e5
```

### Balance after transfer

[Raw log](evidence/balance-after-transfer.log)

![Terminal showing the owner holding 750000 token units and the receiver holding 250000](screenshot/balance-after-transfer.png)

```text
> ckbuilder@1.0.0 week3:balance
> node week-03/work/scripts/token-balance.js

Token id: 0x98ede396b40f15900e9385151f0128fc53e06e7b06dcd539d00d53aa0988408f
owner: 750000 token units in 1 cell(s) — ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2hu2w9xzd308jeqle7y2cyaax3pxwqcmqmzgn78
receiver: 250000 token units in 1 cell(s) — ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqty20dphfsen9s6r26wwkmfwde9gjqh3sc6pftwp
```

### RPC inspection: mint

Two `cell_deps`, an xUDT Type Script on output `0` with the owner lock hash in `args`, and 16 bytes of `outputs_data` holding the amount. [Raw log](evidence/inspect-mint.log)

![Terminal showing JSON-RPC get_transaction output for the mint transaction](screenshot/inspect-mint.png)

```text
> ckbuilder@1.0.0 week3:inspect
> node week-02/work/scripts/inspect-tx.js 0x84008871c693365879770465c1db12a52ed7e813c11de06b329a4c5235b5ca62

get_transaction 0x84008871c693365879770465c1db12a52ed7e813c11de06b329a4c5235b5ca62
tx_status: committed, block_hash: 0x0b9571155c3c76df2dc15c396930fb38df10c81111d6a3e8bd5876d160781ea0
version: 0x0, cell_deps: 2, header_deps: 0, witnesses: 1
  cell_dep 0: 0xbf6fb53876…9d337f5f#0 (code)
  cell_dep 1: 0xf8de3bb47d…4aee5d37#0 (dep_group)

inputs (1):
  0: previous_output 0x153f661e92…a4de2f9f#1, since 0x0
     spends 108086.99995653 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}

outputs (2):
  0: 146 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}, type {code_hash 0x25c29dc317…6c0975bb, hash_type type, args 0xcfb73d966485ff30d5b7e46feb338d80f22da9b9d198851bb11001acfe1d35bb00000000}
     outputs_data[0]: 0x40420f00000000000000000000000000 (binary) — 16 bytes
  1: 107940.99995047 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}, type null
     outputs_data[1]: 0x (empty) — 0 bytes

fee = inputs 108086.99995653 CKB - outputs 108086.99995047 CKB = 0.00000606 CKB
```

### RPC inspection: transfer

Both inputs come from the mint transaction. Outputs `0` and `1` have the same xUDT Type Script, and their amounts add up to the 1,000,000 units spent. [Raw log](evidence/inspect-transfer.log)

![Terminal showing JSON-RPC get_transaction output for the token transfer transaction](screenshot/inspect-transfer.png)

```text
> ckbuilder@1.0.0 week3:inspect
> node week-02/work/scripts/inspect-tx.js 0x803096b90064727153a59985cb4f3bd3d1bf6fd2a9a74bf0b6fe57193645a6e5

get_transaction 0x803096b90064727153a59985cb4f3bd3d1bf6fd2a9a74bf0b6fe57193645a6e5
tx_status: committed, block_hash: 0x9a2c58d52567c856e8c0094400ea0c22e8e124b9eba2ad9b36beb9e7ef5e16b5
version: 0x0, cell_deps: 2, header_deps: 0, witnesses: 1
  cell_dep 0: 0xbf6fb53876…9d337f5f#0 (code)
  cell_dep 1: 0xf8de3bb47d…4aee5d37#0 (dep_group)

inputs (2):
  0: previous_output 0x84008871c6…35b5ca62#0, since 0x0
     spends 146 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}
  1: previous_output 0x84008871c6…35b5ca62#1, since 0x0
     spends 107940.99995047 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}

outputs (3):
  0: 146 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x6453da1ba6199961a1ab4e75b6973725448178c3}, type {code_hash 0x25c29dc317…6c0975bb, hash_type type, args 0xcfb73d966485ff30d5b7e46feb338d80f22da9b9d198851bb11001acfe1d35bb00000000}
     outputs_data[0]: 0x90d00300000000000000000000000000 (binary) — 16 bytes
  1: 146 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}, type {code_hash 0x25c29dc317…6c0975bb, hash_type type, args 0xcfb73d966485ff30d5b7e46feb338d80f22da9b9d198851bb11001acfe1d35bb00000000}
     outputs_data[1]: 0xb0710b00000000000000000000000000 (binary) — 16 bytes
  2: 107794.99994183 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}, type null
     outputs_data[2]: 0x (empty) — 0 bytes

fee = inputs 108086.99995047 CKB - outputs 108086.99994183 CKB = 0.00000864 CKB
```

### Create a DOB

Creates a Spore Cell holding the 16×16 PNG. Output `0` is the Spore Cell and output `1` is the CKB change. [Raw log](evidence/dob-create.log)

![Terminal showing the create-DOB transaction committed in block 23256011](screenshot/dob-create.png)

```text
> ckbuilder@1.0.0 week3:dob-create
> node week-03/work/scripts/create-dob.js

Owner address: ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2hu2w9xzd308jeqle7y2cyaax3pxwqcmqmzgn78
Content: week-03/work/assets/ckbuilder-dob.png (image/png, 196 bytes)
Content sha256: 0x2ae21bb6157628084426b13c2899b1d5dda22f2aa06a85b441ce2e2e8ac6d5d6
Spore id: 0xadf463d5e17a7fa775fcccb1e5c257c50858857d431c254f232dabb94532464f
Spore type: code_hash 0x685a60219309029d01310311dba953d67029170ca4848a4ff638e57002130a0d, hash_type data1
Inputs: 1, outputs: 2, cell_deps: 2
Spore cell: output 0, capacity 355 CKB, data 229 bytes
Estimated cycles: 1770195
Create-DOB transaction sent: 0x00cfe75960d6c1962e06dab712e304f947475e0665faca0dbcb5f907f7c3152a
Testnet Explorer: https://testnet.explorer.nervos.org/transaction/0x00cfe75960d6c1962e06dab712e304f947475e0665faca0dbcb5f907f7c3152a
Committed in block: 23256011
Read back with: npm run week3:dob-read -- 0xadf463d5e17a7fa775fcccb1e5c257c50858857d431c254f232dabb94532464f
Inspect with: npm run week3:inspect -- 0x00cfe75960d6c1962e06dab712e304f947475e0665faca0dbcb5f907f7c3152a
```

### Read the DOB with CCC

`findSpore` returns the live Cell, and the decoded content matches the source file's SHA-256. [Raw log](evidence/dob-read.log)

![Terminal showing the decoded SporeData of the DOB](screenshot/dob-read.png)

```text
> ckbuilder@1.0.0 week3:dob-read
> node week-03/work/scripts/read-dob.js 0xadf463d5e17a7fa775fcccb1e5c257c50858857d431c254f232dabb94532464f

Spore id: 0xadf463d5e17a7fa775fcccb1e5c257c50858857d431c254f232dabb94532464f
Out point: 0x00cfe75960d6c1962e06dab712e304f947475e0665faca0dbcb5f907f7c3152a#0
Capacity: 355 CKB
Lock: code_hash 0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c
Type: code_hash 0x685a60219309029d01310311dba953d67029170ca4848a4ff638e57002130a0d, hash_type data1, args 0xadf463d5e17a7fa775fcccb1e5c257c50858857d431c254f232dabb94532464f
Raw cell data: 229 bytes, starts 0xe5000000100000001d000000e5000000
Decoded SporeData:
  content_type: image/png
  content: 196 bytes, starts 0x89504e470d0a1a0a
  cluster_id: none
Content sha256: 0x2ae21bb6157628084426b13c2899b1d5dda22f2aa06a85b441ce2e2e8ac6d5d6
Saved content to: week-03/evidence/dob-content.png
```

### RPC inspection: DOB

Output `0` has the Spore Type Script with the Spore id in `args`, and `outputs_data[0]` holds the full 229-byte `SporeData`, including the PNG bytes. [Raw log](evidence/inspect-dob.log)

```text
> ckbuilder@1.0.0 week3:inspect
> node week-02/work/scripts/inspect-tx.js 0x00cfe75960d6c1962e06dab712e304f947475e0665faca0dbcb5f907f7c3152a

get_transaction 0x00cfe75960d6c1962e06dab712e304f947475e0665faca0dbcb5f907f7c3152a
tx_status: committed, block_hash: 0xffc98753d0303e3b2bb601b3caffe5ad5d9e74f604fe4e4988937e55a5245d76
version: 0x0, cell_deps: 2, header_deps: 0, witnesses: 2
  cell_dep 0: 0x5e8d2a517d…7d9d5a1f#0 (code)
  cell_dep 1: 0xf8de3bb47d…4aee5d37#0 (dep_group)

inputs (1):
  0: previous_output 0x803096b900…3645a6e5#2, since 0x0
     spends 107794.99994183 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}

outputs (2):
  0: 355 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}, type {code_hash 0x685a602193…02130a0d, hash_type data1, args 0xadf463d5e17a7fa775fcccb1e5c257c50858857d431c254f232dabb94532464f}
     outputs_data[0]: 0xe5000000100000001d000000e500000009000000696d6167652f706e67c400000089504e470d0a1a0a0000000d49484452000000100000001008060000001ff3ff610000008b494441547801adc1d109c3300c45d1fb4c37524752a7aa468a66526d68211f3638a4e77097383bdec58ee74b7c89ae3a65704599a3aed12983ab94c1f060a1cc395306338d8932675006ca602873661a0bcae04719ac3436298399c64d8d4d65ce4c63a1ccf92973561a13ca602873ca9c4119cc3c5850063b1a5d997355993388b3e35dec78bec4bf7c00c8632c8807e59e2f0000000049454e44ae426082 (binary) — 229 bytes
  1: 107439.99993079 CKB, lock{code_hash 0x9bd7e06f3e…bda3cce8, hash_type type, args 0x57e29c5309b179e5907f3e22b04ef4d1099c0c6c}, type null
     outputs_data[1]: 0x (empty) — 0 bytes

fee = inputs 107794.99994183 CKB - outputs 107794.99993079 CKB = 0.00001104 CKB
```
