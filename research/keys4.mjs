// Fills in the pool keys of v4 pools seen in swaps.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeAbiParameters, encodeFunctionData, decodeFunctionResult, parseAbi } from 'viem';
import { rpc } from './rpc.mjs';
const d = JSON.parse(readFileSync('research/swaps.json')); const ids = [...new Set(d.swaps.filter((s) => s[4] === 4).map((s) => s[5]))].filter((i) => !d.pools[i]);
const POSM = '0x58daec3116aae6D93017bAAea7749052E8a04fA7', MGR = '0x8366a39CC670B4001A1121B8F6A443A643e40951';
const abi = parseAbi(['function poolKeys(bytes25) view returns (address,address,uint24,int24,address)', 'function aggregate3((address target,bool allowFailure,bytes callData)[] c) payable returns ((bool success,bytes returnData)[])']);
for (let i = 0; i < ids.length; i += 200) {
  const g = ids.slice(i, i + 200);
  const r = decodeFunctionResult({ abi, functionName: 'aggregate3', data: await rpc('eth_call', [{ to: '0xcA11bde05977b3631167028862bE2a173976CA11', data: encodeFunctionData({ abi, functionName: 'aggregate3', args: [g.map((id) => ({ target: POSM, allowFailure: true, callData: encodeFunctionData({ abi, functionName: 'poolKeys', args: [id.slice(0, 52)] }) }))] }) }, 'latest']) });
  r.forEach((x, k) => { if (!x.success) return; const [a, b, fee, ts, h] = decodeFunctionResult({ abi, functionName: 'poolKeys', data: x.returnData }); if (ts) d.pools[g[k]] = { kind: 4, t0: a.toLowerCase(), t1: b.toLowerCase(), fee, ts, hooks: h.toLowerCase() }; });
}
const use = new Map(); for (const s of d.swaps) use.set(s[5], (use.get(s[5]) || 0) + 1);
let miss = ids.filter((i) => !d.pools[i]).sort((a, b) => use.get(b) - use.get(a)); console.log('v4', ids.length, 'missing after posm', miss.length, 'swaps in missing', miss.reduce((n, i) => n + use.get(i), 0), 'of', d.swaps.length);
const t = Date.now();
for (const id of miss) { if (Date.now() - t > 75000) break;
  for (let hi = d.head; hi > 0; hi -= 1e7) { const l = await rpc('eth_getLogs', [{ address: MGR, fromBlock: '0x' + Math.max(0, hi - 9999999).toString(16), toBlock: '0x' + hi.toString(16), topics: ['0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438', id] }]).catch((e) => { console.log(e.message.slice(0, 100)); return []; });
    if (l[0]) { const [fee, ts, hooks] = decodeAbiParameters([{ type: 'uint24' }, { type: 'int24' }, { type: 'address' }], '0x' + l[0].data.slice(2, 194)); d.pools[id] = { kind: 4, t0: '0x' + l[0].topics[2].slice(26), t1: '0x' + l[0].topics[3].slice(26), fee, ts, hooks: hooks.toLowerCase() }; break; } } }
miss = ids.filter((i) => !d.pools[i]); console.log('still missing', miss.length, 'swaps', miss.reduce((n, i) => n + use.get(i), 0));
writeFileSync('research/swaps.json', JSON.stringify(d));
