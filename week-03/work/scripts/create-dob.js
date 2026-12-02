// Create a DOB: a Spore Cell whose immutable data holds a content type and the content bytes (a PNG).
// Usage: node create-dob.js [--file <path>] [--type <mime>] [--dry-run]
import { readFileSync } from 'node:fs';
import { ccc } from '@ckb-ccc/core';
import { createSpore } from '@ckb-ccc/spore';
import { ckb, run, sendAndWait, sender } from '../../../week-02/work/scripts/lib.js';
import { arg } from './token.js';

const DEFAULT_FILE = new URL('../assets/ckbuilder-dob.png', import.meta.url);

run(async () => {
  const signer = sender();
  const file = arg('--file') ?? DEFAULT_FILE;
  const contentType = arg('--type', 'image/png');
  const content = new Uint8Array(readFileSync(file));

  console.log('Owner address:', await signer.getRecommendedAddress());
  console.log('Content:', String(file).replace(/^file:\/\/.*\/week-03\//, 'week-03/'), `(${contentType}, ${content.length} bytes)`);
  console.log('Content sha256:', ccc.hexFrom(new Uint8Array(await crypto.subtle.digest('SHA-256', content))));

  // createSpore adds the Spore output (type args = Type ID derived from the first input) and its cell dep.
  const { tx, id } = await createSpore({ signer, data: { contentType, content } });
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer, 1000);
  const signed = await signer.signTransaction(tx);

  const i = signed.outputs.findIndex((o) => o.type?.args === id);
  const spore = signed.outputs[i];
  console.log('Spore id:', id);
  console.log(`Spore type: code_hash ${spore.type.codeHash}, hash_type ${spore.type.hashType}`);
  console.log(`Inputs: ${signed.inputs.length}, outputs: ${signed.outputs.length}, cell_deps: ${signed.cellDeps.length}`);
  console.log(`Spore cell: output ${i}, capacity ${ckb(spore.capacity)}, data ${ccc.bytesFrom(signed.outputsData[i]).length} bytes`);

  const txHash = await sendAndWait(signed, 'Create-DOB transaction');
  if (!txHash) return;
  console.log('Read back with: npm run week3:dob-read --', id);
  console.log('Inspect with: npm run week3:inspect --', txHash);
});
