import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ipfsRef } from '../src/state.js';

test('ipfsRef keeps IPFS references and drops everything else', () => {
  const cid = 'bafkreigai5govothyk532simi2a6ktwg5iidylaiyfa6av3xahbhdbs4f4';
  const v0 = 'QmWteNRvhV9NSuPX2vhnURdZBQLDY8K2s99DKRtBLqnaSP';
  assert.equal(ipfsRef(`ipfs://${cid}`), cid);
  assert.equal(ipfsRef(`ipfs://ipfs/${cid}`), cid);
  assert.equal(ipfsRef(`https://gateway.pinata.cloud/ipfs/${cid}`), cid);
  assert.equal(ipfsRef(`https://sumo-ipfs.quicknode-ipfs.com/ipfs/${v0}`), v0);
  assert.equal(ipfsRef(`ipfs://${cid}/logo.png`), `${cid}/logo.png`);
  assert.equal(ipfsRef(`https://ipfs.io/ipfs/${cid}?filename=a.png`), cid);
  assert.equal(ipfsRef('https://example.com/logo.png'), null);
  assert.equal(ipfsRef('data:image/svg+xml;base64,AAAA'), null);
  assert.equal(ipfsRef(`ipfs://${cid}/../../etc/passwd`), null);
  assert.equal(ipfsRef(`ipfs://${cid}/a/<script>`), null);
  assert.equal(ipfsRef(''), null);
  assert.equal(ipfsRef(42), null);
});
