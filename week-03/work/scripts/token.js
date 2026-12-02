// Shared xUDT helpers: the token's Type Script, u128 amount encoding, and balance lookup.
import { ccc } from '@ckb-ccc/core';
import { client } from '../../../week-02/work/scripts/lib.js';

/**
 * xUDT args = owner Lock Script hash (32 bytes) + flags (4 bytes).
 * Flags 0x00000000: owner mode is granted when an input Cell uses the owner's lock,
 * so only the shared Pudge wallet can mint more of this token.
 */
export async function tokenType(ownerLock) {
  return ccc.Script.fromKnownScript(client, ccc.KnownScript.XUdt, ownerLock.hash() + '00000000');
}

/** xUDT data starts with the amount as a 16-byte little-endian u128. */
export const encodeAmount = (amount) => ccc.hexFrom(ccc.numLeToBytes(amount, 16));
export const decodeAmount = (data) => ccc.numLeFromBytes(ccc.bytesFrom(data).slice(0, 16));

export async function tokenBalance(lock, type) {
  let total = 0n;
  let cells = 0;
  for await (const cell of client.findCellsByLock(lock, type, true)) {
    total += decodeAmount(cell.outputData);
    cells += 1;
  }
  return { total, cells };
}

export const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : fallback;
};
