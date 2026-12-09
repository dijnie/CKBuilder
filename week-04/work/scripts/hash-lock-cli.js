#!/usr/bin/env node

/**
 * Command-line client for the hash-lock contract.
 *
 * Usage:
 *   node scripts/hash-lock-cli.js address <preimage>
 *   node scripts/hash-lock-cli.js fund    <preimage> <amountCKB>
 *   node scripts/hash-lock-cli.js unlock  <lockPreimage> <witnessPreimage> <amountCKB> [toAddress]
 *   node scripts/hash-lock-cli.js inspect <txHash>
 *
 * Add `--network devnet` to use the OffCKB devnet; the default is the Pudge
 * Testnet.
 *
 * Testnet: funds come from the shared wallet in testnet-wallet/pudge.key and
 * an unlock pays testnet-wallet/receiver.key by default.
 * Devnet: funds come from PRIVATE_KEY, or OffCKB account #0 when it is unset,
 * and an unlock pays account #1 by default.
 */

import { ccc, hashTypeToBytes, hexFrom } from "@ckb-ccc/core";
import { execFileSync } from "child_process";
import fs from "fs";

const argv = process.argv.slice(2);
const networkFlag = argv.indexOf("--network");
const network = networkFlag >= 0 ? argv.splice(networkFlag, 2)[1] : "testnet";
if (!["devnet", "testnet"].includes(network)) {
  console.error(`Unsupported network "${network}". Use devnet or testnet.`);
  process.exit(2);
}

const EXPLORER = "https://testnet.explorer.nervos.org/transaction/";
const scripts = JSON.parse(fs.readFileSync("deployment/scripts.json", "utf8"));
const systemScripts = JSON.parse(
  fs.readFileSync("deployment/system-scripts.json", "utf8"),
)[network];

function buildClient() {
  if (network === "testnet") {
    return new ccc.ClientPublicTestnet({
      url: "https://testnet.ckb.dev",
      fallbacks: ["https://testnet.ckbapp.dev"],
    });
  }
  return new ccc.ClientPublicTestnet({
    url: "http://localhost:28114",
    scripts: {
      [ccc.KnownScript.Secp256k1Blake160]:
        systemScripts.secp256k1_blake160_sighash_all.script,
      [ccc.KnownScript.Secp256k1Multisig]:
        systemScripts.secp256k1_blake160_multisig_all.script,
      [ccc.KnownScript.AnyoneCanPay]: systemScripts.anyone_can_pay.script,
      [ccc.KnownScript.OmniLock]: systemScripts.omnilock.script,
      [ccc.KnownScript.XUdt]: systemScripts.xudt.script,
      [ccc.KnownScript.NervosDao]: systemScripts.dao.script,
    },
  });
}
const client = buildClient();

function readWalletKey(name) {
  const file = new URL(`../../../testnet-wallet/${name}`, import.meta.url);
  const key = fs.readFileSync(file, "utf8").trim().replace(/^0x/i, "");
  if (!/^[0-9a-f]{64}$/i.test(key)) {
    throw new Error(`testnet-wallet/${name} must hold a 32-byte hex key.`);
  }
  return `0x${key}`;
}

function devnetAccounts() {
  const text = execFileSync("offckb", ["accounts", "--show-private-keys"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return [...text.matchAll(/address: (\S+)\s+privkey: (0x[0-9a-f]{64})/g)].map(
    ([, address, privkey]) => ({ address, privkey }),
  );
}

function funderKey() {
  if (network === "testnet") return readWalletKey("pudge.key");
  return process.env.PRIVATE_KEY ?? devnetAccounts()[0].privkey;
}

async function defaultRecipient() {
  if (network === "devnet") return devnetAccounts()[1].address;
  const receiver = new ccc.SignerCkbPrivateKey(
    client,
    readWalletKey("receiver.key"),
  );
  return (await receiver.getRecommendedAddressObj()).toString();
}

function contractInfo() {
  const contract = scripts[network]?.["hash-lock.bc"];
  const ckbJsVm = systemScripts.ckb_js_vm?.script;
  if (!contract || !ckbJsVm) {
    throw new Error(
      `hash-lock.bc or ckb_js_vm is missing for ${network}. Run \`pnpm run deploy -- --network ${network}\` first.`,
    );
  }
  return {
    contract,
    ckbJsVm,
    cellDeps: [
      ccc.CellDep.from(ckbJsVm.cellDeps[0].cellDep),
      ccc.CellDep.from(contract.cellDeps[0].cellDep),
    ],
  };
}

async function waitCommitted(txHash) {
  if (network === "testnet") console.log(`Explorer: ${EXPLORER}${txHash}`);
  const result = await client.waitTransaction(txHash, 0, 180000);
  if (result?.status !== "committed") {
    throw new Error(`Transaction status: ${result?.status ?? "unknown"}`);
  }
  console.log(`Committed in block: ${result.blockNumber}`);
}

const utf8Hex = (text) => hexFrom(new TextEncoder().encode(text));

function hashLockScript(preimage) {
  const { contract, ckbJsVm } = contractInfo();
  const preimageHash = ccc.hashCkb(utf8Hex(preimage));
  const hashTypeByte = hexFrom(hashTypeToBytes(contract.hashType));
  const args =
    "0x0000" +
    contract.codeHash.slice(2) +
    hashTypeByte.slice(2) +
    preimageHash.slice(2);
  const lock = ccc.Script.from({
    codeHash: ckbJsVm.codeHash,
    hashType: ckbJsVm.hashType,
    args,
  });
  return { lock, preimageHash, hashTypeByte, contract };
}

function printLock(preimage) {
  const { lock, preimageHash, hashTypeByte, contract } =
    hashLockScript(preimage);
  console.log(`Preimage:          "${preimage}" (${utf8Hex(preimage)})`);
  console.log(`blake2b(preimage): ${preimageHash}`);
  console.log("Lock Script:");
  console.log(`  code_hash: ${lock.codeHash}  (ckb-js-vm)`);
  console.log(`  hash_type: ${lock.hashType}`);
  console.log(`  args (${(lock.args.length - 2) / 2} bytes):`);
  console.log(`    [0..2)   0000 (ckb-js-vm flags)`);
  console.log(
    `    [2..34)  ${contract.codeHash.slice(2)} (hash-lock.bc code hash)`,
  );
  console.log(
    `    [34]     ${hashTypeByte.slice(2)} (hash type: ${contract.hashType})`,
  );
  console.log(`    [35..67) ${preimageHash.slice(2)} (expected preimage hash)`);
  const address = ccc.Address.fromScript(lock, client).toString();
  console.log(`Network: ${network}`);
  console.log(`Address: ${address}`);
  return { lock, address };
}

async function fund(preimage, amount) {
  const { lock, address } = printLock(preimage);
  const signer = new ccc.SignerCkbPrivateKey(client, funderKey());
  console.log(
    `Funder:  ${(await signer.getRecommendedAddressObj()).toString()}`,
  );
  const tx = ccc.Transaction.from({
    outputs: [{ lock, capacity: ccc.fixedPointFrom(amount) }],
    outputsData: ["0x"],
  });
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer, 1000);
  const txHash = await signer.sendTransaction(tx);
  console.log(`\nFunding tx sent: ${txHash}`);
  await waitCommitted(txHash);
  const balance = await client.getBalance([lock]);
  console.log(
    `Hash-lock balance: ${ccc.fixedPointToString(balance)} CKB (${address})`,
  );
}

async function unlock(lockPreimage, witnessPreimage, amount, toAddress) {
  const { lock } = printLock(lockPreimage);
  const to = toAddress ?? (await defaultRecipient());
  const toLock = (await ccc.Address.fromString(to, client)).script;
  console.log(
    `\nWitness preimage:  "${witnessPreimage}" (${utf8Hex(witnessPreimage)})`,
  );
  console.log(`blake2b(witness):  ${ccc.hashCkb(utf8Hex(witnessPreimage))}`);
  console.log(`Recipient:         ${to}`);

  const readSigner = new ccc.SignerCkbScriptReadonly(client, lock);
  // The hash lock needs no signature: the witness is set by hand below, so
  // fee completion only has to measure the transaction as it is.
  readSigner.prepareTransaction = async (txLike) =>
    ccc.Transaction.from(txLike);
  const tx = ccc.Transaction.from({
    outputs: [{ lock: toLock, capacity: ccc.fixedPointFrom(amount) }],
    outputsData: ["0x"],
  });
  tx.addCellDeps(...contractInfo().cellDeps);
  await tx.completeInputsByCapacity(readSigner);
  tx.setWitnessArgsAt(
    0,
    ccc.WitnessArgs.from({ lock: utf8Hex(witnessPreimage) }),
  );
  await tx.completeFeeChangeToLock(readSigner, lock, 1000);

  console.log(`Inputs: ${tx.inputs.length}, outputs: ${tx.outputs.length}`);
  try {
    const txHash = await client.sendTransaction(tx);
    console.log(`\nACCEPTED: unlock tx sent: ${txHash}`);
    await waitCommitted(txHash);
    const balance = await client.getBalance([toLock]);
    console.log(`Recipient balance: ${ccc.fixedPointToString(balance)} CKB`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log("\nREJECTED by the node:");
    console.log(message);
    const code = message.match(/error code (-?\d+)/i);
    if (code) console.log(`\nScript exit code: ${code[1]}`);
    process.exitCode = 1;
  }
}

async function inspect(txHash) {
  const response = await client.getTransaction(txHash);
  if (!response) throw new Error(`Transaction not found: ${txHash}`);
  const tx = response.transaction;
  console.log(`Transaction ${txHash} (${network})`);
  console.log(`Status: ${response.status}, block: ${response.blockNumber}`);
  console.log("cell_deps:");
  tx.cellDeps.forEach((d, i) =>
    console.log(
      `  #${i} ${d.outPoint.txHash}#${d.outPoint.index} (${d.depType})`,
    ),
  );
  console.log("inputs:");
  for (const [i, input] of tx.inputs.entries()) {
    await input.completeExtraInfos(client);
    console.log(
      `  #${i} ${input.previousOutput.txHash}#${input.previousOutput.index}  ${ccc.fixedPointToString(input.cellOutput.capacity)} CKB  lock.args=${input.cellOutput.lock.args}`,
    );
  }
  console.log("outputs:");
  tx.outputs.forEach((o, i) =>
    console.log(
      `  #${i} ${ccc.fixedPointToString(o.capacity)} CKB  lock.code_hash=${o.lock.codeHash}  lock.args=${o.lock.args}`,
    ),
  );
  console.log("witnesses:");
  tx.witnesses.forEach((w, i) => {
    let lockField = "";
    try {
      const args = ccc.WitnessArgs.fromBytes(w);
      if (args.lock) {
        const text = new TextDecoder().decode(ccc.bytesFrom(args.lock));
        lockField = `  lock=${args.lock} ("${text}")`;
      }
    } catch {
      // not a WitnessArgs structure
    }
    console.log(
      `  #${i} ${w.length > 80 ? w.slice(0, 80) + "…" : w}${lockField}`,
    );
  });
}

const [command, ...args] = argv;
const commands = {
  address: () => printLock(args[0]),
  fund: () => fund(args[0], args[1]),
  unlock: () => unlock(args[0], args[1], args[2], args[3]),
  inspect: () => inspect(args[0]),
};

if (!commands[command] || args.length === 0) {
  console.error(
    "Usage: hash-lock-cli.js [--network devnet|testnet] address <preimage> | fund <preimage> <ckb> | unlock <lockPreimage> <witnessPreimage> <ckb> [to] | inspect <txHash>",
  );
  process.exit(2);
}

try {
  await commands[command]();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
