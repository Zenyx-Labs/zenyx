import { readFileSync } from 'node:fs'; import { rpc, send } from './rpc.mjs';
const w = JSON.parse(readFileSync('research/arbs.json')); const c = {}; for (const a of w) c[a.block] = Math.max(c[a.block] || 0, a.idx);
const bl = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 60).map((x) => Number(x[0])); let asc = 0, desc = 0, same = 0, firstTip = [], n = 0;
for (let i = 0; i < bl.length; i += 5) for (const r of await send(bl.slice(i, i + 5).map((b, k) => ({ jsonrpc: '2.0', id: k, method: 'eth_getBlockByNumber', params: ['0x' + b.toString(16), true] })))) {
  const base = Number(r.result.baseFeePerGas); const t = r.result.transactions.filter((x) => x.type !== '0x6a').map((x) => Math.min(Number(x.gasPrice), 1e15) - base);
  for (let k = 1; k < t.length; k++) { n++; if (t[k] > t[k - 1]) asc++; else if (t[k] < t[k - 1]) desc++; else same++; }
}
console.log('adjacent pairs', n, 'tip falls', desc, 'tip rises', asc, 'equal', same);
