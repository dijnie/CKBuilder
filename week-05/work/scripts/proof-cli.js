// Image proof of existence CLI.
// Usage: node proof-cli.js wallet | certify <image> [label] | verify <image> [certifierAddress] | show <txHash:index> | list
import { run } from '../../../week-02/work/scripts/lib.js';
import { certify, listProofs, readImage, readProof, verifyHash, walletInfo } from './proof.js';

const USAGE = `Usage:
  node proof-cli.js wallet
  node proof-cli.js certify <image> [label]           label defaults to the file name
  node proof-cli.js verify <image> [certifierAddress] certifier defaults to this wallet
  node proof-cli.js show <txHash:index>
  node proof-cli.js list`;

function printImage(img) {
  console.log(`Image:   ${img.name} (${img.type}, ${img.size} bytes)`);
  console.log(`SHA-256: ${img.hash}`);
}

function printProof(p) {
  console.log(`Proof ${p.outPoint}  [${p.status}]`);
  console.log(`  image SHA-256: ${p.hash ?? '(not a proof Cell)'}`);
  console.log(`  label:         ${JSON.stringify(p.label)}`);
  console.log(`  block:         ${p.blockNumber}  at ${p.timestamp}`);
  console.log(`  certifier:     ${p.certifier}`);
  console.log(`  capacity:      ${p.capacity}`);
  console.log(`  data (hex):    ${p.dataHex}`);
  console.log(`  explorer:      ${p.explorer}`);
}

const commands = {
  async wallet() {
    const w = await walletInfo();
    console.log('Network: Pudge Testnet');
    console.log('Address:', w.address);
    console.log('Balance:', w.balance);
  },

  async certify(path, label) {
    const img = readImage(path);
    printImage(img);
    const p = await certify(img.hash, label ?? img.name);
    if (p.alreadyCertified) {
      console.log('\nAlready certified by this wallet; no transaction sent.');
    } else {
      console.log(`\nCertify tx sent: ${p.txHash}`);
      console.log(`Proof Cell: ${p.capacity} = 8 (capacity) + 53 (secp256k1 lock) + ${p.dataBytes} (data) bytes`);
      console.log(`Fee: ${p.fee} shannons`);
    }
    printProof(p);
  },

  async verify(path, certifier) {
    const img = readImage(path);
    printImage(img);
    const proofs = await verifyHash(img.hash, certifier);
    if (!proofs.length) {
      console.log('\nNOT CERTIFIED: no proof of this exact image under the certifier\'s lock.');
      process.exitCode = 2;
      return;
    }
    const first = proofs[0];
    console.log(`\nVERIFIED: this exact image existed no later than ${first.timestamp} (block ${first.blockNumber}).`);
    proofs.forEach(printProof);
  },

  async show(outPoint) {
    printProof(await readProof(outPoint));
  },

  async list() {
    const proofs = await listProofs();
    console.log(`${proofs.length} live proof Cell(s) under the wallet's lock:`);
    for (const p of proofs) console.log(`  ${p.timestamp}  block ${p.blockNumber}  ${p.hash}  ${JSON.stringify(p.label)}  ${p.outPoint}`);
  },
};

run(async () => {
  const [cmd, ...args] = process.argv.slice(2);
  const fn = commands[cmd];
  if (!fn || (cmd !== 'wallet' && cmd !== 'list' && !args.length)) throw new Error(USAGE);
  await fn(...args);
});
