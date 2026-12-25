import { rpc } from './rpc.mjs';
const V3 = '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67';
const V4 = '0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f';
const V2 = '0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822';
const head = Number(await rpc('eth_blockNumber')); const b = await rpc('eth_getBlockByNumber', ['0x' + head.toString(16), true]);
const o = await rpc('eth_getBlockByNumber', ['0x' + (head - 100000).toString(16), false]);
console.log({ head, secPerBlock: (Number(b.timestamp) - Number(o.timestamp)) / 100000, txs: b.transactions.length, baseFeeGwei: Number(b.baseFeePerGas) / 1e9, client: await rpc('web3_clientVersion').catch((e) => e.message) });
for (const span of [500, 5000, 50000]) for (const [n, t] of [['v3', V3], ['v4', V4], ['v2', V2]]) {
  const s = Date.now();
  try { const l = await rpc('eth_getLogs', [{ fromBlock: '0x' + (head - span).toString(16), toBlock: '0x' + head.toString(16), topics: [t] }]); console.log(span, n, l.length, new Set(l.map((x) => x.address)).size, 'addresses', Date.now() - s, 'ms'); } catch (e) { console.log(span, n, e.message.slice(0, 150)); }
}
