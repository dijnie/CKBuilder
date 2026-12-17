// Image proof of existence: the shared core used by the CLI and the web app.
// A proof is a Cell owned by the certifier's secp256k1 lock, with no Type Script, whose data is
//   [0..8)   "ckbproof"            ASCII marker
//   [8..40)  SHA-256 of the image  32 bytes
//   [40..)   label                 UTF-8, usually the file name, at most 64 bytes
// The block that commits the Cell is the proof: the image existed no later than that block's timestamp.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { ccc } from '@ckb-ccc/core';
import { client, EXPLORER, sender } from '../../../week-02/work/scripts/lib.js';

export { client, EXPLORER };

const MARKER = ccc.bytesFrom('ckbproof', 'utf8');
const HASH_END = MARKER.length + 32;
export const MAX_LABEL_BYTES = 64;
const FEE_RATE = 1000; // shannons per 1000 bytes

export const signer = sender();

// ---- Image and hash helpers ----

const IMAGE_TYPES = [
  ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/gif', [0x47, 0x49, 0x46, 0x38]],
  ['image/webp', [0x52, 0x49, 0x46, 0x46], [0x57, 0x45, 0x42, 0x50]], // "RIFF" .... "WEBP"
];

/** Detects the image type from its first bytes; returns null when the file is not a supported image. */
export function imageType(bytes) {
  const at = (sig, offset) => sig.every((b, i) => bytes[offset + i] === b);
  const hit = IMAGE_TYPES.find(([, head, webp]) => at(head, 0) && (!webp || at(webp, 8)));
  return hit ? hit[0] : null;
}

export function readImage(path) {
  const bytes = readFileSync(path);
  const type = imageType(bytes);
  if (!type) throw new Error(`${path} is not a PNG, JPEG, GIF or WebP image.`);
  return { name: basename(path), type, size: bytes.length, hash: '0x' + createHash('sha256').update(bytes).digest('hex') };
}

export function normalizeHash(value) {
  const hex = String(value ?? '').trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('The image hash must be 32 bytes of hex (a SHA-256 digest).');
  return '0x' + hex;
}

// ---- Proof data encoding ----

export function encodeProof(hash, label = '') {
  const labelBytes = ccc.bytesFrom(String(label), 'utf8');
  if (labelBytes.length > MAX_LABEL_BYTES) throw new Error(`The label is ${labelBytes.length} bytes; the limit is ${MAX_LABEL_BYTES}.`);
  return ccc.hexFrom(ccc.bytesConcat(MARKER, ccc.bytesFrom(normalizeHash(hash)), labelBytes));
}

/** Returns { hash, label }, or null when the data is not a proof. */
export function decodeProof(data) {
  const bytes = ccc.bytesFrom(data);
  if (bytes.length < HASH_END || !MARKER.every((b, i) => bytes[i] === b)) return null;
  return { hash: ccc.hexFrom(bytes.slice(MARKER.length, HASH_END)), label: ccc.bytesTo(bytes.slice(HASH_END), 'utf8') };
}

// ---- OutPoints and formatting ----

/** Accepts "0x<txHash>:<index>", "0x<txHash>#<index>" or "0x<txHash>" (index 0). */
export function parseOutPoint(value) {
  const m = /^(0x[0-9a-fA-F]{64})(?:[:#](\d+))?$/.exec(String(value ?? '').trim());
  if (!m) throw new Error(`Invalid OutPoint "${value}". Use 0x<txHash>:<index>.`);
  return ccc.OutPoint.from({ txHash: m[1].toLowerCase(), index: BigInt(m[2] ?? 0) });
}

export const formatOutPoint = (op) => `${op.txHash}:${Number(op.index)}`;
export const formatCkb = (shannons) => ccc.fixedPointToString(BigInt(shannons)) + ' CKB';

/** Block number and timestamp of the block that committed a transaction. */
async function blockOf(txHash) {
  const res = await client.getTransaction(txHash);
  if (!res || res.status !== 'committed') return { res, blockNumber: null, timestamp: null };
  const header = await client.getHeaderByHash(res.blockHash);
  return { res, blockNumber: res.blockNumber.toString(), timestamp: new Date(Number(header.timestamp)).toISOString() };
}

async function proofView(cell, status) {
  const proof = decodeProof(cell.outputData);
  const { blockNumber, timestamp } = await blockOf(cell.outPoint.txHash);
  return {
    outPoint: formatOutPoint(cell.outPoint),
    status,
    hash: proof?.hash ?? null,
    label: proof?.label ?? null,
    blockNumber,
    timestamp,
    certifier: ccc.Address.fromScript(cell.cellOutput.lock, client).toString(),
    capacity: formatCkb(cell.cellOutput.capacity),
    dataHex: cell.outputData,
    explorer: EXPLORER + cell.outPoint.txHash,
  };
}

// ---- Operations ----

export async function walletInfo() {
  const { script: lock } = await signer.getRecommendedAddressObj();
  return { address: await signer.getRecommendedAddress(), lockArgs: lock.args, balance: formatCkb(await signer.getBalance()) };
}

async function lockOf(address) {
  if (!address) return (await signer.getRecommendedAddressObj()).script;
  return (await ccc.Address.fromString(address, client)).script;
}

/** Live proof Cells under a lock, newest first; with a hash, only proofs of that image. */
async function* findProofCells(lock, hash) {
  const prefix = ccc.hexFrom(hash ? ccc.bytesConcat(MARKER, ccc.bytesFrom(hash)) : MARKER);
  const key = { script: lock, scriptType: 'lock', scriptSearchMode: 'exact', withData: true, filter: { outputData: prefix, outputDataSearchMode: 'prefix' } };
  for await (const cell of client.findCells(key, 'desc')) {
    if (!cell.cellOutput.type && decodeProof(cell.outputData)) yield cell;
  }
}

/** Verify: the proofs of an image hash made by `address` (default: this wallet), oldest first. */
export async function verifyHash(hash, address) {
  const lock = await lockOf(address);
  const proofs = [];
  for await (const cell of findProofCells(lock, normalizeHash(hash))) proofs.push(await proofView(cell, 'live'));
  return proofs.reverse();
}

export async function listProofs() {
  const proofs = [];
  for await (const cell of findProofCells(await lockOf())) proofs.push(await proofView(cell, 'live'));
  return proofs;
}

/** Certificate: reads one proof by OutPoint. It still proves existence after the Cell is spent. */
export async function readProof(outPointValue) {
  const outPoint = parseOutPoint(outPointValue);
  const live = await client.getCellLive(outPoint, true);
  if (live) return proofView(live, 'live');
  const res = await client.getTransaction(outPoint.txHash);
  const cellOutput = res?.transaction.outputs[Number(outPoint.index)];
  if (!cellOutput) throw new Error(`No output ${formatOutPoint(outPoint)} found.`);
  const outputData = res.transaction.outputsData[Number(outPoint.index)] ?? '0x';
  return proofView(ccc.Cell.from({ outPoint, cellOutput, outputData }), res.status === 'committed' ? 'spent' : res.status);
}

/**
 * Certify: one output whose data is the proof; CCC sets its capacity to the minimum the Cell occupies.
 * If this wallet already certified the same image, the earlier proof is returned and nothing is sent.
 */
export async function certify(hash, label = '') {
  const normalized = normalizeHash(hash);
  const data = encodeProof(normalized, label);
  const [existing] = await verifyHash(normalized);
  if (existing) return { ...existing, alreadyCertified: true };

  const { script: lock } = await signer.getRecommendedAddressObj();
  const tx = ccc.Transaction.from({ outputs: [{ lock }], outputsData: [data] });
  // The signer's default cell filter only picks Cells with empty data, so existing proofs are never spent here.
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer, FEE_RATE);
  const signed = await signer.signTransaction(tx);
  const txHash = await client.sendTransaction(signed);
  const result = await client.waitTransaction(txHash, 0, 180000);
  if (result?.status !== 'committed') throw new Error(`Transaction ${txHash} status: ${result?.status ?? 'unknown'}`);

  const fee = (await signed.getInputsCapacity(client)) - signed.getOutputsCapacity();
  const proof = await readProof(`${txHash}:0`);
  return { ...proof, alreadyCertified: false, txHash, fee: fee.toString(), dataBytes: ccc.bytesFrom(data).length };
}
