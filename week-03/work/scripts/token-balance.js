// Show the Week 3 token's balance for the owner wallet and the receiver wallet.
// Usage: node token-balance.js
import { receiver, run, sender } from '../../../week-02/work/scripts/lib.js';
import { tokenBalance, tokenType } from './token.js';

run(async () => {
  const owner = sender();
  const { script: ownerLock } = await owner.getRecommendedAddressObj();
  const type = await tokenType(ownerLock);
  console.log('Token id:', type.hash());
  for (const [name, signer] of [['owner', owner], ['receiver', receiver()]]) {
    const { script: lock } = await signer.getRecommendedAddressObj();
    const { total, cells } = await tokenBalance(lock, type);
    console.log(`${name}: ${total} token units in ${cells} cell(s) — ${await signer.getRecommendedAddress()}`);
  }
});
