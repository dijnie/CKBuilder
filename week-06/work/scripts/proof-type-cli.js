#!/usr/bin/env node

/**
 * Command-line client for the proof-type Type Script.
 *
 * Usage:
 *   node scripts/proof-type-cli.js certify <image> [label]
 *   node scripts/proof-type-cli.js bad     <short|marker|long-label|utf8> [image]
 *   node scripts/proof-type-cli.js modify  <outPoint> <newLabel>
 *   node scripts/proof-type-cli.js destroy <outPoint>
 *   node scripts/proof-type-cli.js inspect <txHash>
 *   node scripts/proof-type-cli.js dump    <txHash> <file>
 *
 * Add `--network devnet` to use the OffCKB devnet; the default is the Pudge
 * Testnet. Testnet signs with testnet-wallet/pudge.key; devnet signs with
 * PRIVATE_KEY, or OffCKB account #0 when it is unset.
 *
 * `bad` and `modify` build transactions the Type Script must reject. When the
 * node rejects one, the CLI writes a ckb-debugger mock transaction for it to
 * `--mock <file>` (default ../evidence/<network>-<command>.mock.json), because
 * a rejected transaction never reaches the chain and cannot be fetched by hash.
 */

import { ccc, hashTypeToBytes, hexFrom } from "@ckb-ccc/core";
import { execFileSync } from "child_process";
import { createHash } from "crypto";
import fs from "fs";
import path from "path";

const argv = process.argv.slice(2);
const takeOption = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv.splice(i, 2)[1] : fallback;
};
const network = takeOption("--network", "testnet");
const mockOption = takeOption("--mock", null);
if (!["devnet", "testnet"].includes(network)) {
  console.error(`Unsupported network "${network}". Use devnet or testnet.`);
  process.exit(2);
}

const EXPLORER = "https://testnet.explorer.nervos.org/transaction/";
const CONTRACT = "proof-type.bc";
const FEE_RATE = 1000;
const ERROR_CODES = {
  10: "data shorter than marker + hash",
  11: 'data does not start with "ckbproof"',
  12: "label longer than 64 bytes",
  13: "label is not valid UTF-8",
  14: "proof modified",
};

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

function signerKey() {
  if (network === "testnet") {
    const file = new URL("../../../testnet-wallet/pudge.key", import.meta.url);
    const key = fs.readFileSync(file, "utf8").trim().replace(/^0x/i, "");
    if (!/^[0-9a-f]{64}$/i.test(key)) {
      throw new Error("testnet-wallet/pudge.key must hold a 32-byte hex key.");
    }
    return `0x${key}`;
  }
  if (process.env.PRIVATE_KEY) return process.env.PRIVATE_KEY;
  const text = execFileSync("offckb", ["accounts", "--show-private-keys"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const match = text.match(/privkey: (0x[0-9a-f]{64})/);
  if (!match) throw new Error("No OffCKB devnet account found.");
  return match[1];
}
const signer = new ccc.SignerCkbPrivateKey(client, signerKey());

// ---- The proof-type Type Script ----

function contractInfo() {
  const contract = scripts[network]?.[CONTRACT];
  const ckbJsVm = systemScripts?.ckb_js_vm?.script;
  if (!contract || !ckbJsVm) {
    throw new Error(
      `${CONTRACT} or ckb_js_vm is missing for ${network}. Run \`pnpm run deploy -- --network ${network}\` first.`,
    );
  }
  // ckb-js-vm args: 2 bytes of flags, then the code hash and hash type of the
  // bytecode Cell it should load. proof-type takes no arguments of its own.
  const args =
    "0x0000" +
    contract.codeHash.slice(2) +
    hexFrom(hashTypeToBytes(contract.hashType)).slice(2);
  return {
    contract,
    type: ccc.Script.from({
      codeHash: ckbJsVm.codeHash,
      hashType: ckbJsVm.hashType,
      args,
    }),
    cellDeps: [
      ccc.CellDep.from(ckbJsVm.cellDeps[0].cellDep),
      ccc.CellDep.from(contract.cellDeps[0].cellDep),
    ],
  };
}

function printTypeScript() {
  const { contract, type } = contractInfo();
  console.log(`Network: ${network}`);
  console.log("Type Script (proof-type):");
  console.log(`  code_hash: ${type.codeHash}  (ckb-js-vm)`);
  console.log(`  hash_type: ${type.hashType}`);
  console.log(`  args:      ${type.args}`);
  console.log(`    [0..2)   0000 (ckb-js-vm flags)`);
  console.log(`    [2..34)  ${contract.codeHash.slice(2)} (proof-type.bc code hash)`);
  console.log(
    `    [34]     ${hexFrom(hashTypeToBytes(contract.hashType)).slice(2)} (hash type: ${contract.hashType})`,
  );
}

// ---- Proof data ----

const utf8 = (text) => new TextEncoder().encode(text);

function imageHash(file) {
  const bytes = fs.readFileSync(file);
  return {
    name: path.basename(file),
    hash: "0x" + createHash("sha256").update(bytes).digest("hex"),
  };
}

/** Encodes proof data without any checks, so malformed proofs can be built on purpose. */
function rawProof(marker, hash, label) {
  const labelBytes = typeof label === "string" ? utf8(label) : label;
  return ccc.hexFrom(
    ccc.bytesConcat(utf8(marker), ccc.bytesFrom(hash), labelBytes),
  );
}

function badProof(kind, image) {
  const { name, hash } = imageHash(image);
  switch (kind) {
    case "short": // marker + 16 bytes: too short to hold the hash
      return ccc.hexFrom(ccc.bytesConcat(utf8("ckbproof"), ccc.bytesFrom(hash).slice(0, 16)));
    case "marker":
      return rawProof("notproof", hash, name);
    case "long-label":
      return rawProof("ckbproof", hash, "x".repeat(65));
    case "utf8": // "f" then a lead byte 0xc3 followed by "(" which is not a continuation byte
      return rawProof("ckbproof", hash, new Uint8Array([0x66, 0xc3, 0x28]));
    default:
      throw new Error("Bad proof kind must be short, marker, long-label or utf8.");
  }
}

function describeData(data) {
  const bytes = ccc.bytesFrom(data);
  const marker = new TextDecoder().decode(bytes.slice(0, 8));
  const hash = ccc.hexFrom(bytes.slice(8, 40));
  const label = new TextDecoder().decode(bytes.slice(40));
  return `${bytes.length} bytes: marker "${marker}", hash ${hash}, label ${JSON.stringify(label)}`;
}

function parseOutPoint(value) {
  const m = /^(0x[0-9a-fA-F]{64})(?:[:#](\d+))?$/.exec(String(value ?? "").trim());
  if (!m) throw new Error(`Invalid OutPoint "${value}". Use 0x<txHash>:<index>.`);
  return ccc.OutPoint.from({ txHash: m[1].toLowerCase(), index: BigInt(m[2] ?? 0) });
}

// ---- Mock transactions for ckb-debugger ----

const rpcScript = (s) =>
  s && { code_hash: s.codeHash, hash_type: s.hashType, args: s.args };
const rpcOutput = (o) => ({
  capacity: ccc.numToHex(o.capacity),
  lock: rpcScript(o.lock),
  type: o.type ? rpcScript(o.type) : null,
});
const rpcOutPoint = (p) => ({ tx_hash: p.txHash, index: ccc.numToHex(p.index) });

async function liveOrHistoricCell(outPoint) {
  const res = await client.getTransaction(outPoint.txHash);
  const index = Number(outPoint.index);
  const output = res?.transaction.outputs[index];
  if (!output) throw new Error(`Cell ${outPoint.txHash}:${index} not found.`);
  return { output, data: res.transaction.outputsData[index] ?? "0x" };
}

/**
 * Writes the transaction in ckb-debugger's mock format: the transaction plus
 * every Cell it reads (inputs, cell deps, and the Cells inside dep groups).
 */
async function writeMockTx(tx, file) {
  const inputs = [];
  for (const input of tx.inputs) {
    const { output, data } = await liveOrHistoricCell(input.previousOutput);
    inputs.push({
      input: { previous_output: rpcOutPoint(input.previousOutput), since: ccc.numToHex(input.since) },
      output: rpcOutput(output),
      data,
      header: null,
    });
  }
  const cellDeps = [];
  const addDep = async (dep) => {
    const { output, data } = await liveOrHistoricCell(dep.outPoint);
    cellDeps.push({
      cell_dep: { out_point: rpcOutPoint(dep.outPoint), dep_type: dep.depType === "depGroup" ? "dep_group" : "code" },
      output: rpcOutput(output),
      data,
      header: null,
    });
    if (dep.depType === "depGroup") {
      for (const member of decodeOutPointVec(data)) {
        await addDep(ccc.CellDep.from({ outPoint: member, depType: "code" }));
      }
    }
  };
  for (const dep of tx.cellDeps) await addDep(dep);

  const mock = {
    mock_info: { inputs, cell_deps: cellDeps, header_deps: [] },
    tx: {
      version: ccc.numToHex(tx.version),
      cell_deps: tx.cellDeps.map((d) => ({
        out_point: rpcOutPoint(d.outPoint),
        dep_type: d.depType === "depGroup" ? "dep_group" : "code",
      })),
      header_deps: tx.headerDeps,
      inputs: tx.inputs.map((i) => ({
        previous_output: rpcOutPoint(i.previousOutput),
        since: ccc.numToHex(i.since),
      })),
      outputs: tx.outputs.map(rpcOutput),
      outputs_data: tx.outputsData,
      witnesses: tx.witnesses,
    },
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(mock, null, 2)}\n`);
  return file;
}

/** OutPointVec in Molecule: a 4-byte little-endian count, then 36-byte OutPoints. */
function decodeOutPointVec(data) {
  const bytes = ccc.bytesFrom(data);
  const count = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  return Array.from({ length: count }, (_, i) => {
    const item = bytes.slice(4 + i * 36, 4 + (i + 1) * 36);
    return ccc.OutPoint.from({
      txHash: ccc.hexFrom(item.slice(0, 32)),
      index: new DataView(item.buffer, item.byteOffset).getUint32(32, true),
    });
  });
}

// ---- Sending ----

async function waitCommitted(txHash) {
  if (network === "testnet") console.log(`Explorer: ${EXPLORER}${txHash}`);
  const result = await client.waitTransaction(txHash, 0, 180000);
  if (result?.status !== "committed") {
    throw new Error(`Transaction status: ${result?.status ?? "unknown"}`);
  }
  console.log(`Committed in block: ${result.blockNumber}`);
}

/** Sends a signed transaction; on rejection prints the node error, the exit code and dumps a mock tx. */
async function send(tx, mockName) {
  const signed = await signer.signTransaction(tx);
  const txHash = signed.hash();
  console.log(`Inputs: ${signed.inputs.length}, outputs: ${signed.outputs.length}`);
  try {
    await client.sendTransaction(signed);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log("\nREJECTED by the node:");
    console.log(message);
    const code = message.match(/error code (-?\d+)/i)?.[1];
    if (code) console.log(`\nScript exit code: ${code} (${ERROR_CODES[code] ?? "unknown"})`);
    const source = message.match(/source: ([A-Za-z]+\[\d+\]\.[A-Za-z]+)/)?.[1];
    if (source) console.log(`Failing script group: ${source}`);
    const file = mockOption ?? `../evidence/${network}-${mockName}.mock.json`;
    await writeMockTx(signed, file);
    console.log(`Unsent tx hash: ${txHash}`);
    console.log(`Mock transaction for ckb-debugger: ${file}`);
    process.exitCode = 1;
    return null;
  }
  console.log(`\nACCEPTED: tx sent: ${txHash}`);
  await waitCommitted(txHash);
  return txHash;
}

async function completeAndSend(tx, mockName) {
  tx.addCellDeps(...contractInfo().cellDeps);
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer, FEE_RATE);
  return send(tx, mockName);
}

// ---- Commands ----

async function certify(image, label) {
  printTypeScript();
  const { name, hash } = imageHash(image);
  const data = rawProof("ckbproof", hash, label ?? name);
  const { script: lock } = await signer.getRecommendedAddressObj();
  console.log(`\nCertifier: ${await signer.getRecommendedAddress()}`);
  console.log(`Image:     ${image}`);
  console.log(`Data:      ${describeData(data)}`);
  const tx = ccc.Transaction.from({
    outputs: [{ lock, type: contractInfo().type }],
    outputsData: [data],
  });
  console.log(`Capacity:  ${ccc.fixedPointToString(tx.outputs[0].capacity)} CKB (minimum for lock + type + data)`);
  const txHash = await completeAndSend(tx, "certify");
  if (txHash) console.log(`Proof ${txHash}:0`);
}

async function bad(kind, image = "../../week-05/work/assets/original.png") {
  printTypeScript();
  const data = badProof(kind, image);
  const { script: lock } = await signer.getRecommendedAddressObj();
  console.log(`\nMalformed proof (${kind}): ${describeData(data)}`);
  const tx = ccc.Transaction.from({
    outputs: [{ lock, type: contractInfo().type }],
    outputsData: [data],
  });
  await completeAndSend(tx, `bad-${kind}`);
}

async function spendProof(outPointValue) {
  const outPoint = parseOutPoint(outPointValue);
  const cell = await client.getCellLive(outPoint, true);
  if (!cell) throw new Error(`${outPointValue} is not a live Cell.`);
  if (!cell.cellOutput.type?.eq(contractInfo().type)) {
    throw new Error(`${outPointValue} does not carry the proof-type Type Script.`);
  }
  console.log(`Spending proof ${outPointValue}: ${describeData(cell.outputData)}`);
  return cell;
}

async function modify(outPointValue, newLabel) {
  printTypeScript();
  const cell = await spendProof(outPointValue);
  const hash = ccc.hexFrom(ccc.bytesFrom(cell.outputData).slice(8, 40));
  const data = rawProof("ckbproof", hash, newLabel);
  console.log(`New data: ${describeData(data)}`);
  const tx = ccc.Transaction.from({
    inputs: [{ previousOutput: cell.outPoint }],
    outputs: [{ lock: cell.cellOutput.lock, type: cell.cellOutput.type }],
    outputsData: [data],
  });
  await completeAndSend(tx, "modify");
}

async function destroy(outPointValue) {
  printTypeScript();
  const cell = await spendProof(outPointValue);
  const tx = ccc.Transaction.from({ inputs: [{ previousOutput: cell.outPoint }] });
  tx.addCellDeps(...contractInfo().cellDeps);
  await tx.completeFeeChangeToLock(signer, cell.cellOutput.lock, FEE_RATE);
  console.log(`Capacity back to the certifier: ${ccc.fixedPointToString(tx.outputs[0].capacity)} CKB`);
  await send(tx, "destroy");
}

async function inspect(txHash) {
  const response = await client.getTransaction(txHash);
  if (!response) throw new Error(`Transaction not found: ${txHash}`);
  const tx = response.transaction;
  const { type } = contractInfo();
  console.log(`Transaction ${txHash} (${network})`);
  console.log(`Status: ${response.status}, block: ${response.blockNumber}`);
  console.log("cell_deps:");
  tx.cellDeps.forEach((d, i) =>
    console.log(`  #${i} ${d.outPoint.txHash}:${d.outPoint.index} (${d.depType})`),
  );
  console.log("inputs:");
  for (const [i, input] of tx.inputs.entries()) {
    await input.completeExtraInfos(client);
    const proof = input.cellOutput.type?.eq(type) ? "  type=proof-type" : "";
    console.log(
      `  #${i} ${input.previousOutput.txHash}:${input.previousOutput.index}  ${ccc.fixedPointToString(input.cellOutput.capacity)} CKB${proof}`,
    );
  }
  console.log("outputs:");
  tx.outputs.forEach((o, i) => {
    const isProof = o.type?.eq(type);
    console.log(
      `  #${i} ${ccc.fixedPointToString(o.capacity)} CKB  type=${isProof ? "proof-type" : o.type ? o.type.codeHash : "none"}`,
    );
    if (isProof) console.log(`      data ${describeData(tx.outputsData[i])}`);
  });
}

async function dump(txHash, file) {
  const response = await client.getTransaction(txHash);
  if (!response) throw new Error(`Transaction not found: ${txHash}`);
  console.log(`Mock transaction written: ${await writeMockTx(response.transaction, file)}`);
}

const [command, ...args] = argv;
const commands = {
  certify: () => certify(args[0], args[1]),
  bad: () => bad(args[0], args[1]),
  modify: () => modify(args[0], args[1]),
  destroy: () => destroy(args[0]),
  inspect: () => inspect(args[0]),
  dump: () => dump(args[0], args[1]),
};

if (!commands[command] || args.length === 0) {
  console.error(
    "Usage: proof-type-cli.js [--network devnet|testnet] [--mock file] certify <image> [label] | bad <short|marker|long-label|utf8> [image] | modify <outPoint> <newLabel> | destroy <outPoint> | inspect <txHash> | dump <txHash> <file>",
  );
  process.exit(2);
}

try {
  await commands[command]();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
