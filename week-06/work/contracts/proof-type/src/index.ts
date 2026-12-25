// proof-type: a Type Script for the Week 5 image proof-of-existence Cells.
//
// Proof data layout (the same as week-05/work/scripts/proof.js):
//   [0..8)   "ckbproof"   ASCII marker
//   [8..40)  SHA-256      32 bytes
//   [40..)   label        valid UTF-8, at most 64 bytes
//
// CKB runs a Type Script once per script group: every input and output in the
// transaction that carries this exact script. The rules are:
//   - create  (group outputs only):     every output must hold valid proof data
//   - destroy (group inputs only):      allowed, the lock already guards ownership
//   - modify  (group inputs and outputs): rejected, a proof never changes

import * as bindings from "@ckb-js-std/bindings";
import { HighLevel, log } from "@ckb-js-std/core";

const MARKER = [0x63, 0x6b, 0x62, 0x70, 0x72, 0x6f, 0x6f, 0x66]; // "ckbproof"
const HASH_END = MARKER.length + 32;
const MAX_LABEL_BYTES = 64;

// Codes 1-9 are taken by CKB syscall errors, so this script starts at 10.
const ERROR_DATA_TOO_SHORT = 10;
const ERROR_BAD_MARKER = 11;
const ERROR_LABEL_TOO_LONG = 12;
const ERROR_LABEL_NOT_UTF8 = 13;
const ERROR_PROOF_MODIFIED = 14;

/** Strict UTF-8 check: no overlong forms, no surrogates, nothing above U+10FFFF. */
function isUtf8(bytes: Uint8Array): boolean {
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    let extra: number;
    let min: number;
    let cp: number;
    if (b < 0x80) {
      i += 1;
      continue;
    } else if (b >= 0xc2 && b <= 0xdf) {
      extra = 1;
      min = 0x80;
      cp = b & 0x1f;
    } else if (b >= 0xe0 && b <= 0xef) {
      extra = 2;
      min = 0x800;
      cp = b & 0x0f;
    } else if (b >= 0xf0 && b <= 0xf4) {
      extra = 3;
      min = 0x10000;
      cp = b & 0x07;
    } else {
      return false;
    }
    if (i + extra >= bytes.length) return false;
    for (let k = 1; k <= extra; k++) {
      const c = bytes[i + k];
      if ((c & 0xc0) !== 0x80) return false;
      cp = (cp << 6) | (c & 0x3f);
    }
    if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      return false;
    }
    i += extra + 1;
  }
  return true;
}

/** Returns 0 when the data is a valid proof, otherwise this script's error code. */
function checkProof(data: Uint8Array): number {
  if (data.length < HASH_END) return ERROR_DATA_TOO_SHORT;
  for (let i = 0; i < MARKER.length; i++) {
    if (data[i] !== MARKER[i]) return ERROR_BAD_MARKER;
  }
  const label = data.subarray(HASH_END);
  if (label.length > MAX_LABEL_BYTES) return ERROR_LABEL_TOO_LONG;
  if (!isUtf8(label)) return ERROR_LABEL_NOT_UTF8;
  return 0;
}

const DESCRIPTIONS: Record<number, string> = {
  [ERROR_DATA_TOO_SHORT]: "data is shorter than marker + 32-byte hash",
  [ERROR_BAD_MARKER]: 'data does not start with "ckbproof"',
  [ERROR_LABEL_TOO_LONG]: "label is longer than 64 bytes",
  [ERROR_LABEL_NOT_UTF8]: "label is not valid UTF-8",
};

function groupData(source: bindings.SourceType): Uint8Array[] {
  return new HighLevel.QueryIter(HighLevel.loadCellData, source)
    .toArray()
    .map((buffer) => new Uint8Array(buffer));
}

function main(): number {
  log.setLevel(log.LogLevel.Debug);
  const inputs = groupData(bindings.SOURCE_GROUP_INPUT);
  const outputs = groupData(bindings.SOURCE_GROUP_OUTPUT);
  log.debug(
    `proof-type: ${inputs.length} group input(s), ${outputs.length} group output(s)`,
  );

  if (inputs.length > 0 && outputs.length > 0) {
    log.error(
      `proof-type: proofs cannot be modified (${inputs.length} in, ${outputs.length} out)`,
    );
    return ERROR_PROOF_MODIFIED;
  }

  for (let i = 0; i < outputs.length; i++) {
    const code = checkProof(outputs[i]);
    if (code !== 0) {
      log.error(
        `proof-type: group output #${i} (${outputs[i].length} bytes): ${DESCRIPTIONS[code]}`,
      );
      return code;
    }
    log.debug(
      `proof-type: group output #${i} ok, ${outputs[i].length - HASH_END}-byte label`,
    );
  }

  if (outputs.length === 0) {
    log.debug(`proof-type: destroying ${inputs.length} proof(s)`);
  }
  return 0;
}

bindings.exit(main());
