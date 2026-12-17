// Local web app for image proof of existence. It signs with the shared Pudge wallet, so it only listens on 127.0.0.1.
// The browser hashes the image itself and sends only the SHA-256, so the image never leaves the user's machine.
// Usage: node server.js   (then open http://127.0.0.1:5175)
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { certify, listProofs, readProof, verifyHash, walletInfo } from '../scripts/proof.js';

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT ?? 5175);
const page = readFileSync(new URL('./index.html', import.meta.url));

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) throw new Error('Request body too large.');
  }
  return JSON.parse(body || '{}');
}

async function route(req, url) {
  const q = (name) => url.searchParams.get(name);
  switch (`${req.method} ${url.pathname}`) {
    case 'GET /api/wallet': return walletInfo();
    case 'GET /api/proofs': return listProofs();
    case 'GET /api/verify': return verifyHash(q('hash'), q('certifier') || undefined);
    case 'GET /api/proof': return readProof(q('outPoint'));
    case 'POST /api/certify': {
      const { hash, label } = await readJson(req);
      return certify(hash, label);
    }
    default: return undefined;
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(page);
  }
  const started = Date.now();
  try {
    const result = await route(req, url);
    if (result === undefined) {
      res.writeHead(404, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Not found' }));
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(result));
    if (req.method === 'POST') {
      const what = result.alreadyCertified ? `already certified in ${result.outPoint}` : `tx ${result.txHash}`;
      console.log(`POST ${url.pathname} ${result.hash} -> ${what} (${Date.now() - started} ms)`);
    } else if (url.pathname === '/api/verify') {
      console.log(`GET /api/verify ${url.searchParams.get('hash')} -> ${result.length ? 'VERIFIED' : 'NOT CERTIFIED'}`);
    }
  } catch (error) {
    console.error(`${req.method} ${url.pathname}: ${error.message}`);
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: error.message }));
  }
});

server.listen(PORT, HOST, () => console.log(`Image proof of existence running at http://${HOST}:${PORT} (Pudge Testnet)`));
