// Read a DOB back with CCC: find the live Spore Cell by its id and decode its Molecule data.
// Usage: node read-dob.js <spore_id>
import { writeFileSync } from 'node:fs';
import { ccc } from '@ckb-ccc/core';
import { findSpore } from '@ckb-ccc/spore';
import { ckb, client, run } from '../../../week-02/work/scripts/lib.js';

const OUT = new URL('../../evidence/', import.meta.url);

run(async () => {
  const id = process.argv[2];
  if (!/^0x[0-9a-f]{64}$/i.test(id ?? '')) throw new Error('Usage: npm run week3:dob-read -- <spore_id>');

  const found = await findSpore(client, id);
  if (!found) throw new Error('Spore not found (not committed yet, or melted).');
  const { cell, sporeData } = found;
  const raw = ccc.bytesFrom(cell.outputData);
  const content = ccc.bytesFrom(sporeData.content);

  console.log('Spore id:', id);
  console.log(`Out point: ${cell.outPoint.txHash}#${Number(cell.outPoint.index)}`);
  console.log('Capacity:', ckb(cell.cellOutput.capacity));
  console.log(`Lock: code_hash ${cell.cellOutput.lock.codeHash}, args ${cell.cellOutput.lock.args}`);
  console.log(`Type: code_hash ${cell.cellOutput.type.codeHash}, hash_type ${cell.cellOutput.type.hashType}, args ${cell.cellOutput.type.args}`);
  console.log(`Raw cell data: ${raw.length} bytes, starts ${ccc.hexFrom(raw.slice(0, 16))}`);
  console.log('Decoded SporeData:');
  console.log('  content_type:', sporeData.contentType);
  console.log(`  content: ${content.length} bytes, starts ${ccc.hexFrom(content.slice(0, 8))}`);
  console.log('  cluster_id:', sporeData.clusterId ?? 'none');
  console.log('Content sha256:', ccc.hexFrom(new Uint8Array(await crypto.subtle.digest('SHA-256', content))));

  if (sporeData.contentType.startsWith('image/')) {
    const file = new URL('dob-content.' + sporeData.contentType.split('/')[1], OUT);
    writeFileSync(file, content);
    console.log('Saved content to:', file.pathname.replace(/^.*\/week-03\//, 'week-03/'));
  }
});
