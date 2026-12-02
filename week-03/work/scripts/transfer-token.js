// Transfer xUDT tokens from the shared Pudge wallet to another address, with token change.
// Usage: node transfer-token.js [--amount <units>] [--to <ckt1... address>] [--dry-run]
import { ccc } from '@ckb-ccc/core';
import { ckb, receiver, run, sendAndWait, sender } from '../../../week-02/work/scripts/lib.js';
import { arg, decodeAmount, encodeAmount, tokenBalance, tokenType } from './token.js';

run(async () => {
  const from = sender();
  const { script: fromLock } = await from.getRecommendedAddressObj();
  const type = await tokenType(fromLock);
  const to = arg('--to') ?? (await receiver().getRecommendedAddress());
  const { script: toLock } = await ccc.Address.fromString(to, from.client);
  const amount = BigInt(arg('--amount', '250000'));

  console.log('From:', await from.getRecommendedAddress());
  console.log('To:  ', to);
  console.log('Token id:', type.hash());
  const before = (await tokenBalance(fromLock, type)).total;
  console.log('Sender token balance before:', before.toString());
  if (before < amount) throw new Error(`Not enough tokens (${before} < ${amount}). Run npm run week3:mint first.`);

  const tx = ccc.Transaction.from({ outputs: [{ lock: toLock, type }], outputsData: [encodeAmount(amount)] });
  await tx.completeInputsByUdt(from, type);
  const change = (await tx.getInputsUdtBalance(from.client, type)) - tx.getOutputsUdtBalance(type);
  if (change > 0n) tx.addOutput({ lock: fromLock, type }, encodeAmount(change));
  await tx.addCellDepsOfKnownScripts(from.client, ccc.KnownScript.XUdt);
  await tx.completeInputsByCapacity(from);
  await tx.completeFeeBy(from, 1000);
  const signed = await from.signTransaction(tx);

  console.log(`Inputs: ${signed.inputs.length}, outputs: ${signed.outputs.length}`);
  signed.outputs.forEach((o, i) => {
    const token = o.type?.eq(type) ? `, token ${decodeAmount(signed.outputsData[i])}` : '';
    console.log(`  output ${i}: ${ckb(o.capacity)}${token}`);
  });

  const txHash = await sendAndWait(signed, 'Token transfer');
  if (!txHash) return;
  console.log('Sender token balance after:', (await tokenBalance(fromLock, type)).total.toString());
  console.log('Receiver token balance after:', (await tokenBalance(toLock, type)).total.toString());
  console.log('Inspect with: npm run week3:inspect --', txHash);
});
