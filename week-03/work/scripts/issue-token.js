// Issue (mint) an xUDT fungible token owned by the shared Pudge wallet.
// Usage: node issue-token.js [--amount <units>] [--dry-run]
import { ccc } from '@ckb-ccc/core';
import { ckb, run, sendAndWait, sender } from '../../../week-02/work/scripts/lib.js';
import { arg, encodeAmount, tokenBalance, tokenType } from './token.js';

run(async () => {
  const signer = sender();
  const { script: lock } = await signer.getRecommendedAddressObj();
  const type = await tokenType(lock);
  const amount = BigInt(arg('--amount', '1000000'));

  console.log('Owner address:', await signer.getRecommendedAddress());
  console.log('Owner lock hash:', lock.hash());
  console.log('xUDT type code_hash:', type.codeHash, 'hash_type:', type.hashType);
  console.log('xUDT type args:', type.args);
  console.log('Token id (type script hash):', type.hash());
  console.log('Mint amount:', amount.toString());

  const tx = ccc.Transaction.from({ outputs: [{ lock, type }], outputsData: [encodeAmount(amount)] });
  await tx.addCellDepsOfKnownScripts(signer.client, ccc.KnownScript.XUdt);
  await tx.completeInputsByCapacity(signer); // owner-lock inputs unlock owner mode
  await tx.completeFeeBy(signer, 1000);
  const signed = await signer.signTransaction(tx);

  console.log(`Inputs: ${signed.inputs.length}, outputs: ${signed.outputs.length}, cell_deps: ${signed.cellDeps.length}`);
  console.log('Token cell capacity:', ckb(signed.outputs[0].capacity));
  console.log('Token cell data:', signed.outputsData[0]);

  const txHash = await sendAndWait(signed, 'Issue-token transaction');
  if (!txHash) return;
  const { total, cells } = await tokenBalance(lock, type);
  console.log(`Owner token balance: ${total} (${cells} cell${cells === 1 ? '' : 's'})`);
  console.log('Inspect with: npm run week3:inspect --', txHash);
});
